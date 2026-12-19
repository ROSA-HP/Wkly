import mongoose from 'mongoose';
import { Category, ALLOWED_CATEGORY_KINDS } from '../db/models/Category.js';
import { ALLOWED_COLORS, Task } from '../db/models/Task.js';
import { Project } from '../db/models/Project.js';
import {
  fallbackCategories,
  fallbackProjects,
  fallbackTasks,
  FallbackCategory,
} from '../db/memoryStore.js';
import { sanitizeStringValue } from '../middleware/securityMiddleware.js';
import { AllowedColorName, Category as CategoryDTO, CategoryKind } from '../types.js';

export const DEFAULT_CATEGORY_SEEDS: Array<{
  name: string;
  color: AllowedColorName;
  icon: string;
  kind: CategoryKind;
  order: number;
}> = [
  { name: 'Training', color: 'Pink', icon: 'dumbbell', kind: 'training', order: 0 },
  { name: 'Studying', color: 'Blue', icon: 'book-open', kind: 'studying', order: 1 },
  { name: 'Other', color: 'Yellow', icon: 'sparkles', kind: 'other', order: 2 },
];

function serializeCategory(doc: any): CategoryDTO {
  const raw = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: raw.id || raw._id?.toString(),
    userId: raw.userId,
    name: raw.name,
    color: raw.color,
    icon: raw.icon,
    kind: raw.kind,
    order: Number(raw.order) || 0,
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : undefined,
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : undefined,
  };
}

export function mapLegacyCategoryToKind(legacyCategory?: string): CategoryKind {
  const upper = String(legacyCategory || 'OTHER').toUpperCase();
  if (upper === 'TRAINING' || upper === 'RECOVERY') return 'training';
  if (upper === 'STUDYING') return 'studying';
  return 'other';
}

export function mapKindToLegacyCategory(kind?: CategoryKind): 'TRAINING' | 'STUDYING' | 'OTHER' {
  if (kind === 'training') return 'TRAINING';
  if (kind === 'studying') return 'STUDYING';
  return 'OTHER';
}

export async function ensureDefaultCategoriesForUser(userId: string): Promise<CategoryDTO[]> {
  if (mongoose.connection.readyState === 1) {
    let existing = await Category.find({ userId }).sort({ order: 1, createdAt: 1 });
    if (existing.length === 0) {
      const seedDocs = DEFAULT_CATEGORY_SEEDS.map((c) => ({ ...c, userId }));
      existing = (await Category.insertMany(seedDocs)) as any;
    }
    return existing.map(serializeCategory);
  }

  let userCats = fallbackCategories.filter((c) => c.userId === userId);
  if (userCats.length === 0) {
    const now = new Date().toISOString();
    const seeded: FallbackCategory[] = DEFAULT_CATEGORY_SEEDS.map((c, idx) => ({
      id: `cat-${userId}-${c.kind}-${idx}-${Date.now()}`,
      userId,
      name: c.name,
      color: c.color,
      icon: c.icon,
      kind: c.kind,
      order: c.order,
      createdAt: now,
      updatedAt: now,
    }));
    fallbackCategories.push(...seeded);
    userCats = seeded;
  }
  return userCats
    .slice()
    .sort((a, b) => a.order - b.order)
    .map(serializeCategory);
}

export async function getCategoryByIdForUser(
  userId: string,
  categoryId: string
): Promise<{ category: CategoryDTO | null; forbidden: boolean }> {
  if (mongoose.connection.readyState === 1) {
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return { category: null, forbidden: false };
    }
    const doc = await Category.findById(categoryId);
    if (!doc) return { category: null, forbidden: false };
    if (String(doc.userId) !== userId) {
      return { category: null, forbidden: true };
    }
    return { category: serializeCategory(doc), forbidden: false };
  }

  const found = fallbackCategories.find((c) => c.id === categoryId);
  if (!found) return { category: null, forbidden: false };
  if (found.userId !== userId) return { category: null, forbidden: true };
  return { category: serializeCategory(found), forbidden: false };
}

export function validateCategoryPayload(
  body: Record<string, any>,
  isUpdate = false
): { data?: Partial<FallbackCategory>; error?: string } {
  const data: Partial<FallbackCategory> = {};

  if (!isUpdate || body.name !== undefined) {
    const rawName = typeof body.name === 'string' ? sanitizeStringValue(body.name).trim() : '';
    if (!rawName) {
      return { error: 'Category name is required' };
    }
    if (rawName.length > 80) {
      return { error: 'Category name cannot exceed 80 characters' };
    }
    data.name = rawName;
  }

  if (!isUpdate || body.color !== undefined) {
    const rawColor = body.color ?? 'Mint';
    if (!ALLOWED_COLORS.includes(rawColor)) {
      return { error: `Invalid category color. Allowed: ${ALLOWED_COLORS.join(', ')}` };
    }
    data.color = rawColor as AllowedColorName;
  }

  if (!isUpdate || body.icon !== undefined) {
    const rawIcon = typeof body.icon === 'string' ? sanitizeStringValue(body.icon).trim() : 'tag';
    if (!rawIcon || rawIcon.length > 64) {
      return { error: 'Category icon must be between 1 and 64 characters' };
    }
    data.icon = rawIcon;
  }

  if (!isUpdate || body.kind !== undefined) {
    const rawKind = (body.kind ?? 'other') as CategoryKind;
    if (!ALLOWED_CATEGORY_KINDS.includes(rawKind)) {
      return { error: 'Category kind must be one of: training, studying, other' };
    }
    data.kind = rawKind;
  }

  if (body.order !== undefined) {
    const num = Number(body.order);
    if (!Number.isFinite(num) || num < 0 || num > 10000) {
      return { error: 'Category order must be a number between 0 and 10000' };
    }
    data.order = Math.round(num);
  } else if (!isUpdate) {
    data.order = 0;
  }

  return { data };
}

export async function createCategoryForUser(
  userId: string,
  payload: Partial<FallbackCategory>
): Promise<CategoryDTO> {
  if (mongoose.connection.readyState === 1) {
    const created = new Category({
      userId,
      name: payload.name,
      color: payload.color || 'Mint',
      icon: payload.icon || 'tag',
      kind: payload.kind || 'other',
      order: payload.order ?? 0,
    });
    await created.save();
    return serializeCategory(created);
  }

  const now = new Date().toISOString();
  const created: FallbackCategory = {
    id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    name: payload.name || 'Untitled',
    color: (payload.color as AllowedColorName) || 'Mint',
    icon: payload.icon || 'tag',
    kind: (payload.kind as CategoryKind) || 'other',
    order: payload.order ?? 0,
    createdAt: now,
    updatedAt: now,
  };
  fallbackCategories.push(created);
  return serializeCategory(created);
}

export async function updateCategoryForUser(
  userId: string,
  categoryId: string,
  patch: Partial<FallbackCategory>
): Promise<{ category: CategoryDTO | null; forbidden: boolean }> {
  if (mongoose.connection.readyState === 1) {
    if (!mongoose.Types.ObjectId.isValid(categoryId)) {
      return { category: null, forbidden: false };
    }
    const existing = await Category.findById(categoryId);
    if (!existing) return { category: null, forbidden: false };
    if (String(existing.userId) !== userId) {
      return { category: null, forbidden: true };
    }
    const updated = await Category.findOneAndUpdate(
      { _id: categoryId, userId },
      { $set: patch },
      { new: true, runValidators: true }
    );
    return { category: updated ? serializeCategory(updated) : null, forbidden: false };
  }

  const index = fallbackCategories.findIndex((c) => c.id === categoryId);
  if (index === -1) return { category: null, forbidden: false };
  if (fallbackCategories[index].userId !== userId) {
    return { category: null, forbidden: true };
  }
  fallbackCategories[index] = {
    ...fallbackCategories[index],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  return { category: serializeCategory(fallbackCategories[index]), forbidden: false };
}

export async function deleteCategoryWithReassign(
  userId: string,
  categoryId: string,
  reassignTo?: string
): Promise<{
  deleted: boolean;
  forbidden?: boolean;
  notFound?: boolean;
  error?: string;
  code?: string;
  taskCount?: number;
}> {
  const existingCheck = await getCategoryByIdForUser(userId, categoryId);
  if (existingCheck.forbidden) {
    return { deleted: false, forbidden: true };
  }
  if (!existingCheck.category) {
    return { deleted: false, notFound: true };
  }

  if (mongoose.connection.readyState === 1) {
    const taskCount = await Task.countDocuments({ userId, categoryId });
    if (taskCount > 0) {
      if (!reassignTo || reassignTo === categoryId) {
        return {
          deleted: false,
          error: 'Category has existing tasks and cannot be deleted without a valid reassignTo categoryId.',
          code: 'CATEGORY_IN_USE',
          taskCount,
        };
      }
      const targetCheck = await getCategoryByIdForUser(userId, reassignTo);
      if (targetCheck.forbidden) {
        return { deleted: false, forbidden: true };
      }
      if (!targetCheck.category) {
        return {
          deleted: false,
          error: 'Target reassignTo category not found.',
          code: 'REASSIGN_TARGET_NOT_FOUND',
        };
      }
      await Task.updateMany(
        { userId, categoryId },
        {
          $set: {
            categoryId: targetCheck.category.id,
            category: mapKindToLegacyCategory(targetCheck.category.kind),
          },
        }
      );
    }

    await Project.updateMany(
      { userId, categoryId },
      { $set: { categoryId: reassignTo && reassignTo !== categoryId ? reassignTo : null } }
    );
    await Category.deleteOne({ _id: categoryId, userId });
    return { deleted: true };
  }

  const affected = fallbackTasks.filter((t) => t.userId === userId && t.categoryId === categoryId);
  if (affected.length > 0) {
    if (!reassignTo || reassignTo === categoryId) {
      return {
        deleted: false,
        error: 'Category has existing tasks and cannot be deleted without a valid reassignTo categoryId.',
        code: 'CATEGORY_IN_USE',
        taskCount: affected.length,
      };
    }
    const targetCheck = await getCategoryByIdForUser(userId, reassignTo);
    if (targetCheck.forbidden) {
      return { deleted: false, forbidden: true };
    }
    if (!targetCheck.category) {
      return {
        deleted: false,
        error: 'Target reassignTo category not found.',
        code: 'REASSIGN_TARGET_NOT_FOUND',
      };
    }
    for (const task of affected) {
      task.categoryId = targetCheck.category.id;
      task.category = mapKindToLegacyCategory(targetCheck.category.kind);
    }
  }

  for (const proj of fallbackProjects) {
    if (proj.userId === userId && proj.categoryId === categoryId) {
      proj.categoryId = reassignTo && reassignTo !== categoryId ? reassignTo : null;
    }
  }

  const idx = fallbackCategories.findIndex((c) => c.id === categoryId && c.userId === userId);
  if (idx !== -1) {
    fallbackCategories.splice(idx, 1);
  }
  return { deleted: true };
}
