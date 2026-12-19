import express, { Response, NextFunction } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import {
  enforceUserTokenQuota,
  recordUserTokenConsumption,
  attachTokenQuotaHeaders,
} from '../middleware/tokenQuota.js';
import { sanitizeStringValue } from '../middleware/securityMiddleware.js';
import { getCategoryByIdForUser } from '../services/categoryService.js';
import { generateAiProjectBreakdown } from '../services/projectBreakdownService.js';
import {
  addProjectNote,
  buildProjectTree,
  createProjectForUser,
  deleteProjectForUser,
  deleteProjectNote,
  getAllProjectRollupsForUser,
  getProjectByIdForUser,
  getProjectRollupForUser,
  listProjectsForUser,
  reorderProjectsForUser,
  updateProjectForUser,
  updateProjectNote,
  validateParentAssignment,
  validateProjectPayload,
} from '../services/projectService.js';
import { detectPromptInjection } from './taskRoutes.js';

export const router = express.Router();

router.use(requireAuth);

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/projects
 * Returns flat projects array by default, or { flat, tree, rollups? } when ?tree=true / ?includeRollups=true.
 */
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const flat = await listProjectsForUser(req.userId!);
    const includeTree = req.query?.tree === 'true';
    const includeRollups = req.query?.includeRollups === 'true';

    if (includeTree && includeRollups) {
      const rollups = await getAllProjectRollupsForUser(req.userId!, flat);
      return res.json({
        flat,
        tree: buildProjectTree(flat),
        rollups,
      });
    }
    if (includeTree) {
      return res.json({
        flat,
        tree: buildProjectTree(flat),
      });
    }
    if (includeRollups) {
      const rollups = await getAllProjectRollupsForUser(req.userId!, flat);
      return res.json({
        flat,
        rollups,
      });
    }
    return res.json(flat);
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/projects/reorder
 * Reorders and optionally re-parents projects while enforcing BOLA, cycle, and depth <= 3 constraints.
 */
router.put('/reorder', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const items = req.body?.items;
    const result = await reorderProjectsForUser(req.userId!, items);
    if (!result.ok) {
      return res.status(result.statusCode || 400).json({
        error: result.error || 'Failed to reorder projects',
        ...(result.code ? { code: result.code } : {}),
      });
    }

    const rollups = await getAllProjectRollupsForUser(req.userId!, result.flat);
    return res.json({
      flat: result.flat,
      tree: result.tree,
      rollups,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/projects/ai-breakdown
 * Generates a strict JSON preview of sub-projects and tasks from a user goal + deadline.
 * Never creates database records directly — frontend must confirm before persisting.
 */
router.post(
  '/ai-breakdown',
  enforceUserTokenQuota,
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const rawGoal = typeof req.body?.goal === 'string' ? req.body.goal : '';
      const cleanGoal = sanitizeStringValue(rawGoal).trim();
      if (!cleanGoal) {
        return res.status(400).json({ error: 'Project goal is required' });
      }
      if (cleanGoal.length > 600) {
        return res.status(400).json({ error: 'Project goal cannot exceed 600 characters' });
      }
      if (detectPromptInjection(rawGoal) || detectPromptInjection(cleanGoal)) {
        return res.status(400).json({
          error: 'Invalid goal prompt: suspicious instruction-override content blocked',
          code: 'PROMPT_INJECTION_BLOCKED',
        });
      }

      let deadline: string | null = null;
      if (req.body?.deadline !== undefined && req.body.deadline !== null && req.body.deadline !== '') {
        if (typeof req.body.deadline !== 'string' || !YMD_REGEX.test(req.body.deadline.trim())) {
          return res.status(400).json({ error: 'deadline must be YYYY-MM-DD or null' });
        }
        deadline = req.body.deadline.trim();
      }

      let projectTitle =
        typeof req.body?.projectTitle === 'string'
          ? sanitizeStringValue(req.body.projectTitle).trim().slice(0, 160)
          : undefined;
      let categoryKind: 'training' | 'studying' | 'other' =
        req.body?.categoryKind === 'training' ||
        req.body?.categoryKind === 'studying' ||
        req.body?.categoryKind === 'other'
          ? req.body.categoryKind
          : 'other';

      if (req.body?.projectId !== undefined && req.body.projectId !== null && req.body.projectId !== '') {
        const projectId = String(req.body.projectId);
        const check = await getProjectByIdForUser(req.userId!, projectId);
        if (check.forbidden) {
          return res.status(403).json({
            error: 'Forbidden: Cannot generate breakdown for another user project (BOLA protection)',
            code: 'BOLA_FORBIDDEN',
          });
        }
        if (!check.project) {
          return res.status(404).json({ error: 'Project not found' });
        }
        if (!projectTitle) projectTitle = check.project.title;
        if (!deadline && check.project.deadline) deadline = check.project.deadline;
        if (check.project.categoryId) {
          const catCheck = await getCategoryByIdForUser(req.userId!, check.project.categoryId);
          if (catCheck.category) {
            categoryKind = catCheck.category.kind;
          }
        }
      }

      const result = await generateAiProjectBreakdown({
        goal: cleanGoal,
        deadline,
        projectTitle,
        categoryKind,
      });

      const updatedQuota = await recordUserTokenConsumption(
        req.userId!,
        result.tokensUsedEstimate
      );
      attachTokenQuotaHeaders(res, updatedQuota);

      return res.json({
        preview: result.preview,
        source: result.source,
        ...(result.warning ? { warning: result.warning } : {}),
        quota: updatedQuota,
      });
    } catch (err: any) {
      const status = Number(err?.status || err?.statusCode || 0);
      if (status === 429) {
        return res.status(429).json({
          error: 'AI provider rate limit reached. Please retry shortly.',
          code: 'AI_PROVIDER_RATE_LIMIT',
        });
      }
      if (err?.message && String(err.message).startsWith('Invalid AI breakdown output:')) {
        return res.status(502).json({
          error: err.message,
          code: 'AI_INVALID_JSON_OUTPUT',
        });
      }
      next(err);
    }
  }
);

/**
 * GET /api/projects/:id
 * Returns project details plus rollup metrics across the project and all descendants.
 */
router.get('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = String(req.params.id);
    const check = await getProjectByIdForUser(req.userId!, projectId);
    if (check.forbidden) {
      return res.status(403).json({
        error: 'Forbidden: You do not have permission to access this project (BOLA protection)',
        code: 'BOLA_FORBIDDEN',
      });
    }
    if (!check.project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const rollup = await getProjectRollupForUser(req.userId!, projectId);
    res.json({
      ...check.project,
      rollup,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/projects
 * Creates a project or sub-project (max depth 3).
 */
router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const validation = await validateProjectPayload(req.userId!, req.body || {}, false);
    if (validation.error || !validation.data) {
      return res
        .status(validation.statusCode || 400)
        .json({ error: validation.error || 'Invalid project payload' });
    }

    if (validation.data.parentId) {
      const parentCheck = await validateParentAssignment(
        req.userId!,
        null,
        validation.data.parentId
      );
      if (!parentCheck.ok) {
        return res.status(parentCheck.statusCode || 400).json({
          error: parentCheck.error,
          code: parentCheck.code,
        });
      }
    }

    const created = await createProjectForUser(req.userId!, validation.data);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/projects/:id
 * Updates a project owned by req.userId, enforcing parentId cycle & depth constraints.
 */
router.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = String(req.params.id);
    const existingCheck = await getProjectByIdForUser(req.userId!, projectId);
    if (existingCheck.forbidden) {
      return res.status(403).json({
        error: 'Forbidden: Cannot modify a project belonging to another user (BOLA protection)',
        code: 'BOLA_FORBIDDEN',
      });
    }
    if (!existingCheck.project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const validation = await validateProjectPayload(req.userId!, req.body || {}, true);
    if (validation.error || !validation.data) {
      return res
        .status(validation.statusCode || 400)
        .json({ error: validation.error || 'Invalid project payload' });
    }

    if (validation.data.parentId !== undefined) {
      const parentCheck = await validateParentAssignment(
        req.userId!,
        projectId,
        validation.data.parentId ?? null
      );
      if (!parentCheck.ok) {
        return res.status(parentCheck.statusCode || 400).json({
          error: parentCheck.error,
          code: parentCheck.code,
        });
      }
    }

    const updated = await updateProjectForUser(req.userId!, projectId, validation.data);
    if (!updated.project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    res.json(updated.project);
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/projects/:id
 * Deletes a project and its descendants with task handling mode ("deleteTasks" | "unassignTasks").
 */
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const projectId = String(req.params.id);
    const rawMode =
      typeof req.query?.mode === 'string'
        ? req.query.mode
        : typeof req.body?.mode === 'string'
        ? req.body.mode
        : 'unassignTasks';

    if (rawMode !== 'deleteTasks' && rawMode !== 'unassignTasks') {
      return res.status(400).json({
        error: 'Invalid delete mode. Must be "deleteTasks" or "unassignTasks".',
      });
    }

    const result = await deleteProjectForUser(req.userId!, projectId, rawMode);
    if (result.forbidden) {
      return res.status(403).json({
        error: 'Forbidden: Cannot delete a project belonging to another user (BOLA protection)',
        code: 'BOLA_FORBIDDEN',
      });
    }
    if (result.notFound) {
      return res.status(404).json({ error: 'Project not found' });
    }

    res.json({ success: true, deletedProjectIds: result.deletedProjectIds });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/projects/:id/notes
 */
router.post('/:id/notes', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await addProjectNote(req.userId!, String(req.params.id), req.body?.text);
    if (result.error) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        ...(result.statusCode === 403 ? { code: 'BOLA_FORBIDDEN' } : {}),
      });
    }
    res.status(201).json({ note: result.note, project: result.project });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/projects/:id/notes/:noteId
 */
router.put('/:id/notes/:noteId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await updateProjectNote(
      req.userId!,
      String(req.params.id),
      String(req.params.noteId),
      req.body?.text
    );
    if (result.error) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        ...(result.statusCode === 403 ? { code: 'BOLA_FORBIDDEN' } : {}),
      });
    }
    res.json({ note: result.note, project: result.project });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/projects/:id/notes/:noteId
 */
router.delete('/:id/notes/:noteId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await deleteProjectNote(
      req.userId!,
      String(req.params.id),
      String(req.params.noteId)
    );
    if (result.error) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        ...(result.statusCode === 403 ? { code: 'BOLA_FORBIDDEN' } : {}),
      });
    }
    res.json({ success: true, project: result.project });
  } catch (err) {
    next(err);
  }
});
