import express, { Response, NextFunction } from 'express';
import { requireAuth, AuthRequest } from '../middleware/auth.js';
import {
  createCategoryForUser,
  deleteCategoryWithReassign,
  ensureDefaultCategoriesForUser,
  updateCategoryForUser,
  validateCategoryPayload,
} from '../services/categoryService.js';

export const router = express.Router();

router.use(requireAuth);

/**
 * GET /api/categories
 * Lists all categories belonging to the authenticated user (auto-seeding defaults if empty).
 */
router.get('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const categories = await ensureDefaultCategoriesForUser(req.userId!);
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/categories
 * Creates a new custom category bound to req.userId.
 */
router.post('/', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const validation = validateCategoryPayload(req.body || {}, false);
    if (validation.error || !validation.data) {
      return res.status(400).json({ error: validation.error || 'Invalid category payload' });
    }
    const created = await createCategoryForUser(req.userId!, validation.data);
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/categories/:id
 * Updates a category owned by req.userId (BOLA protected).
 */
router.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const categoryId = String(req.params.id);
    const validation = validateCategoryPayload(req.body || {}, true);
    if (validation.error || !validation.data) {
      return res.status(400).json({ error: validation.error || 'Invalid category payload' });
    }
    if (Object.keys(validation.data).length === 0) {
      return res.status(400).json({ error: 'No valid category fields provided for update' });
    }

    const result = await updateCategoryForUser(req.userId!, categoryId, validation.data);
    if (result.forbidden) {
      return res.status(403).json({
        error: 'Forbidden: Cannot modify a category belonging to another user (BOLA protection)',
        code: 'BOLA_FORBIDDEN',
      });
    }
    if (!result.category) {
      return res.status(404).json({ error: 'Category not found' });
    }
    res.json(result.category);
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/categories/:id
 * Deletes a category owned by req.userId.
 * Rejects deletion if tasks reference the category unless a valid `reassignTo` target is provided.
 */
router.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const categoryId = String(req.params.id);
    const rawReassign =
      typeof req.query?.reassignTo === 'string'
        ? req.query.reassignTo
        : typeof req.body?.reassignTo === 'string'
        ? req.body.reassignTo
        : undefined;

    const result = await deleteCategoryWithReassign(req.userId!, categoryId, rawReassign);
    if (result.forbidden) {
      return res.status(403).json({
        error: 'Forbidden: Cannot delete or reassign to a category belonging to another user (BOLA protection)',
        code: 'BOLA_FORBIDDEN',
      });
    }
    if (result.notFound) {
      return res.status(404).json({ error: 'Category not found' });
    }
    if (!result.deleted) {
      return res.status(400).json({
        error: result.error,
        code: result.code,
        taskCount: result.taskCount,
      });
    }

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});
