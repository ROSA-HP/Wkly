import express, { Response, NextFunction } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import {
  addProjectNote,
  buildProjectTree,
  createProjectForUser,
  deleteProjectForUser,
  deleteProjectNote,
  getProjectByIdForUser,
  getProjectRollupForUser,
  listProjectsForUser,
  updateProjectForUser,
  updateProjectNote,
  validateParentAssignment,
  validateProjectPayload,
} from '../services/projectService.js';

export const router = express.Router();

router.use(requireAuth);

/**
 * GET /api/projects
 * Returns flat projects array by default, or { flat, tree } when ?tree=true.
 */
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const flat = await listProjectsForUser(req.userId!);
    const includeTree = req.query?.tree === 'true';
    if (includeTree) {
      return res.json({
        flat,
        tree: buildProjectTree(flat),
      });
    }
    return res.json(flat);
  } catch (err) {
    next(err);
  }
});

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
