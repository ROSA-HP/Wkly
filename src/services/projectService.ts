import mongoose from 'mongoose';
import {
  Project,
  ALLOWED_PROJECT_STATUSES,
  MAX_PROJECT_DEPTH,
  MAX_PROJECT_NOTES,
  MAX_PROJECT_NOTE_LENGTH,
} from '../db/models/Project.js';
import { ALLOWED_COLORS, Task } from '../db/models/Task.js';
import {
  fallbackProjects,
  fallbackTasks,
  FallbackProject,
} from '../db/memoryStore.js';
import { sanitizeStringValue } from '../middleware/securityMiddleware.js';
import {
  AllowedColorName,
  Project as ProjectDTO,
  ProjectNote,
  ProjectRollup,
  ProjectStatus,
  ProjectTreeNode,
} from '../types.js';
import { formatYmd } from '../utils/dateUtils.js';
import { getCategoryByIdForUser } from './categoryService.js';

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function serializeProject(doc: any): ProjectDTO {
  const raw = typeof doc?.toObject === 'function' ? doc.toObject() : doc;
  return {
    id: raw.id || raw._id?.toString(),
    userId: raw.userId,
    title: raw.title,
    description: raw.description || '',
    categoryId: raw.categoryId ?? null,
    color: raw.color || 'Lavender',
    icon: raw.icon || 'folder',
    status: raw.status || 'active',
    startDate: raw.startDate ?? null,
    deadline: raw.deadline ?? null,
    parentId: raw.parentId ?? null,
    order: Number(raw.order) || 0,
    notes: Array.isArray(raw.notes)
      ? raw.notes.map((n: any) => ({
          id: n.id,
          text: n.text,
          createdAt: n.createdAt,
          updatedAt: n.updatedAt,
        }))
      : [],
    createdAt: raw.createdAt ? new Date(raw.createdAt).toISOString() : undefined,
    updatedAt: raw.updatedAt ? new Date(raw.updatedAt).toISOString() : undefined,
  };
}

export async function listProjectsForUser(userId: string): Promise<ProjectDTO[]> {
  if (mongoose.connection.readyState === 1) {
    const docs = await Project.find({ userId }).sort({ order: 1, createdAt: 1 });
    return docs.map(serializeProject);
  }
  return fallbackProjects
    .filter((p) => p.userId === userId)
    .slice()
    .sort((a, b) => a.order - b.order)
    .map(serializeProject);
}

export function buildProjectTree(flatProjects: ProjectDTO[]): ProjectTreeNode[] {
  const nodeMap = new Map<string, ProjectTreeNode>();
  for (const p of flatProjects) {
    nodeMap.set(p.id, { ...p, children: [] });
  }
  const roots: ProjectTreeNode[] = [];
  for (const node of nodeMap.values()) {
    if (node.parentId && nodeMap.has(node.parentId)) {
      nodeMap.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

function getDepthOfProject(
  projectId: string,
  byId: Map<string, ProjectDTO>
): { depth: number; hasCycle: boolean } {
  let depth = 0;
  let currentId: string | null = projectId;
  const visited = new Set<string>();
  while (currentId) {
    if (visited.has(currentId)) {
      return { depth, hasCycle: true };
    }
    visited.add(currentId);
    const current = byId.get(currentId);
    if (!current) break;
    depth += 1;
    currentId = current.parentId;
  }
  return { depth, hasCycle: false };
}

function getDescendantIds(rootId: string, allProjects: ProjectDTO[]): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const p of allProjects) {
    if (p.parentId) {
      const list = childrenByParent.get(p.parentId) || [];
      list.push(p.id);
      childrenByParent.set(p.parentId, list);
    }
  }
  const descendants: string[] = [];
  const queue: string[] = [...(childrenByParent.get(rootId) || [])];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    descendants.push(id);
    const kids = childrenByParent.get(id) || [];
    for (const k of kids) {
      queue.push(k);
    }
  }
  return descendants;
}

function getSubtreeHeight(rootId: string, allProjects: ProjectDTO[]): number {
  const children = allProjects.filter((p) => p.parentId === rootId);
  if (children.length === 0) return 1;
  let maxChild = 0;
  for (const child of children) {
    maxChild = Math.max(maxChild, getSubtreeHeight(child.id, allProjects));
  }
  return 1 + maxChild;
}

export async function validateParentAssignment(
  userId: string,
  projectId: string | null,
  newParentId: string | null
): Promise<{ ok: boolean; statusCode?: number; error?: string; code?: string }> {
  if (!newParentId) return { ok: true };

  if (projectId && newParentId === projectId) {
    return {
      ok: false,
      statusCode: 400,
      error: 'A project cannot be its own parent.',
      code: 'PROJECT_CYCLE_DETECTED',
    };
  }

  const allUserProjects = await listProjectsForUser(userId);
  const byId = new Map(allUserProjects.map((p) => [p.id, p]));
  let parent = byId.get(newParentId);

  // Check if parent exists under another user (BOLA protection)
  if (!parent) {
    if (mongoose.connection.readyState === 1) {
      if (mongoose.Types.ObjectId.isValid(newParentId)) {
        const foreign = await Project.findById(newParentId);
        if (foreign && String(foreign.userId) !== userId) {
          return {
            ok: false,
            statusCode: 403,
            error: 'Forbidden: Cannot assign parent project belonging to another user.',
            code: 'BOLA_FORBIDDEN',
          };
        }
      }
    } else {
      const foreign = fallbackProjects.find((p) => p.id === newParentId);
      if (foreign && foreign.userId !== userId) {
        return {
          ok: false,
          statusCode: 403,
          error: 'Forbidden: Cannot assign parent project belonging to another user.',
          code: 'BOLA_FORBIDDEN',
        };
      }
    }
    return {
      ok: false,
      statusCode: 404,
      error: 'Parent project not found.',
      code: 'PARENT_PROJECT_NOT_FOUND',
    };
  }

  if (projectId) {
    const descendants = new Set(getDescendantIds(projectId, allUserProjects));
    if (descendants.has(newParentId)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'Cannot move a project under its own descendant (cycle detected).',
        code: 'PROJECT_CYCLE_DETECTED',
      };
    }
  }

  const { depth: parentDepth, hasCycle } = getDepthOfProject(newParentId, byId);
  if (hasCycle) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Project hierarchy cycle detected.',
      code: 'PROJECT_CYCLE_DETECTED',
    };
  }

  const subtreeHeight = projectId ? getSubtreeHeight(projectId, allUserProjects) : 1;
  if (parentDepth + subtreeHeight > MAX_PROJECT_DEPTH) {
    return {
      ok: false,
      statusCode: 400,
      error: `Project hierarchy cannot exceed maximum depth of ${MAX_PROJECT_DEPTH}.`,
      code: 'MAX_PROJECT_DEPTH_EXCEEDED',
    };
  }

  return { ok: true };
}

export async function validateProjectPayload(
  userId: string,
  body: Record<string, any>,
  isUpdate = false
): Promise<{ data?: Partial<FallbackProject>; statusCode?: number; error?: string }> {
  const data: Partial<FallbackProject> = {};

  if (!isUpdate || body.title !== undefined) {
    const title = typeof body.title === 'string' ? sanitizeStringValue(body.title).trim() : '';
    if (!title) {
      return { statusCode: 400, error: 'Project title is required' };
    }
    if (title.length > 200) {
      return { statusCode: 400, error: 'Project title cannot exceed 200 characters' };
    }
    data.title = title;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string') {
      return { statusCode: 400, error: 'Project description must be a string' };
    }
    const desc = sanitizeStringValue(body.description).trim();
    if (desc.length > 2000) {
      return { statusCode: 400, error: 'Project description cannot exceed 2000 characters' };
    }
    data.description = desc;
  } else if (!isUpdate) {
    data.description = '';
  }

  if (body.categoryId !== undefined) {
    if (body.categoryId === null || body.categoryId === '') {
      data.categoryId = null;
    } else if (typeof body.categoryId === 'string') {
      const catCheck = await getCategoryByIdForUser(userId, body.categoryId);
      if (catCheck.forbidden) {
        return { statusCode: 403, error: 'Forbidden: Category belongs to another user' };
      }
      if (!catCheck.category) {
        return { statusCode: 404, error: 'Category not found' };
      }
      data.categoryId = catCheck.category.id;
    } else {
      return { statusCode: 400, error: 'categoryId must be a string or null' };
    }
  } else if (!isUpdate) {
    data.categoryId = null;
  }

  if (!isUpdate || body.color !== undefined) {
    const rawColor = body.color ?? 'Lavender';
    if (!ALLOWED_COLORS.includes(rawColor)) {
      return { statusCode: 400, error: `Invalid color. Allowed: ${ALLOWED_COLORS.join(', ')}` };
    }
    data.color = rawColor as AllowedColorName;
  }

  if (!isUpdate || body.icon !== undefined) {
    const rawIcon = typeof body.icon === 'string' ? sanitizeStringValue(body.icon).trim() : 'folder';
    if (!rawIcon || rawIcon.length > 64) {
      return { statusCode: 400, error: 'Icon must be between 1 and 64 characters' };
    }
    data.icon = rawIcon;
  }

  if (!isUpdate || body.status !== undefined) {
    const rawStatus = (body.status ?? 'active') as ProjectStatus;
    if (!ALLOWED_PROJECT_STATUSES.includes(rawStatus)) {
      return { statusCode: 400, error: 'Status must be one of: active, paused, completed, archived' };
    }
    data.status = rawStatus;
  }

  if (body.startDate !== undefined) {
    if (body.startDate === null || body.startDate === '') {
      data.startDate = null;
    } else if (typeof body.startDate === 'string' && YMD_REGEX.test(body.startDate.trim())) {
      data.startDate = body.startDate.trim();
    } else {
      return { statusCode: 400, error: 'startDate must be YYYY-MM-DD or null' };
    }
  } else if (!isUpdate) {
    data.startDate = null;
  }

  if (body.deadline !== undefined) {
    if (body.deadline === null || body.deadline === '') {
      data.deadline = null;
    } else if (typeof body.deadline === 'string' && YMD_REGEX.test(body.deadline.trim())) {
      data.deadline = body.deadline.trim();
    } else {
      return { statusCode: 400, error: 'deadline must be YYYY-MM-DD or null' };
    }
  } else if (!isUpdate) {
    data.deadline = null;
  }

  if (body.parentId !== undefined) {
    data.parentId = body.parentId === null || body.parentId === '' ? null : String(body.parentId);
  } else if (!isUpdate) {
    data.parentId = null;
  }

  if (body.order !== undefined) {
    const orderNum = Number(body.order);
    if (!Number.isFinite(orderNum) || orderNum < 0 || orderNum > 10000) {
      return { statusCode: 400, error: 'order must be between 0 and 10000' };
    }
    data.order = Math.round(orderNum);
  } else if (!isUpdate) {
    data.order = 0;
  }

  if (body.notes !== undefined) {
    if (!Array.isArray(body.notes)) {
      return { statusCode: 400, error: 'notes must be an array' };
    }
    if (body.notes.length > MAX_PROJECT_NOTES) {
      return { statusCode: 400, error: `Cannot exceed ${MAX_PROJECT_NOTES} notes per project` };
    }
    const now = new Date().toISOString();
    const cleanedNotes: ProjectNote[] = [];
    for (let i = 0; i < body.notes.length; i++) {
      const n = body.notes[i];
      const text = typeof n?.text === 'string' ? sanitizeStringValue(n.text).trim() : '';
      if (!text) continue;
      if (text.length > MAX_PROJECT_NOTE_LENGTH) {
        return {
          statusCode: 400,
          error: `Note text cannot exceed ${MAX_PROJECT_NOTE_LENGTH} characters`,
        };
      }
      cleanedNotes.push({
        id: sanitizeStringValue(String(n?.id || `note-${Date.now()}-${i}`)).slice(0, 100),
        text,
        createdAt: typeof n?.createdAt === 'string' ? n.createdAt : now,
        updatedAt: typeof n?.updatedAt === 'string' ? n.updatedAt : now,
      });
    }
    data.notes = cleanedNotes;
  } else if (!isUpdate) {
    data.notes = [];
  }

  return { data };
}

export async function getProjectByIdForUser(
  userId: string,
  projectId: string
): Promise<{ project: ProjectDTO | null; forbidden: boolean }> {
  if (mongoose.connection.readyState === 1) {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      return { project: null, forbidden: false };
    }
    const doc = await Project.findById(projectId);
    if (!doc) return { project: null, forbidden: false };
    if (String(doc.userId) !== userId) {
      return { project: null, forbidden: true };
    }
    return { project: serializeProject(doc), forbidden: false };
  }

  const found = fallbackProjects.find((p) => p.id === projectId);
  if (!found) return { project: null, forbidden: false };
  if (found.userId !== userId) return { project: null, forbidden: true };
  return { project: serializeProject(found), forbidden: false };
}

export async function getProjectRollupForUser(
  userId: string,
  projectId: string
): Promise<ProjectRollup> {
  const allProjects = await listProjectsForUser(userId);
  const descendantIds = getDescendantIds(projectId, allProjects);
  const scopeIds = new Set([projectId, ...descendantIds]);
  const scopeProjects = allProjects.filter((p) => scopeIds.has(p.id));

  let scopedTasks: Array<{ status?: string; completed?: boolean; dueDate?: string | null }> = [];
  if (mongoose.connection.readyState === 1) {
    scopedTasks = await Task.find({ userId, projectId: { $in: Array.from(scopeIds) } })
      .select('status completed dueDate')
      .lean();
  } else {
    scopedTasks = fallbackTasks.filter(
      (t) => t.userId === userId && t.projectId && scopeIds.has(t.projectId)
    );
  }

  let doneTasks = 0;
  let inProgressTasks = 0;
  let todoTasks = 0;

  for (const t of scopedTasks) {
    const st = t.status || (t.completed ? 'done' : 'todo');
    if (st === 'done') doneTasks += 1;
    else if (st === 'in_progress') inProgressTasks += 1;
    else todoTasks += 1;
  }

  const totalTasks = scopedTasks.length;
  const progress = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 1000) / 1000 : 0;

  const candidateDeadlines: string[] = [];
  for (const p of scopeProjects) {
    if (p.deadline && YMD_REGEX.test(p.deadline)) {
      candidateDeadlines.push(p.deadline);
    }
  }
  for (const t of scopedTasks) {
    const isDone = (t.status || (t.completed ? 'done' : 'todo')) === 'done';
    if (!isDone && t.dueDate && YMD_REGEX.test(t.dueDate)) {
      candidateDeadlines.push(t.dueDate);
    }
  }
  candidateDeadlines.sort();

  const todayYmd = formatYmd(new Date());
  const upcoming = candidateDeadlines.find((d) => d >= todayYmd);
  const nextDeadline = upcoming || candidateDeadlines[0] || null;

  return {
    projectId,
    totalTasks,
    doneTasks,
    inProgressTasks,
    todoTasks,
    progress,
    descendantCount: descendantIds.length,
    nextDeadline,
  };
}

export async function createProjectForUser(
  userId: string,
  payload: Partial<FallbackProject>
): Promise<ProjectDTO> {
  if (mongoose.connection.readyState === 1) {
    const doc = new Project({
      ...payload,
      userId,
    });
    await doc.save();
    return serializeProject(doc);
  }

  const now = new Date().toISOString();
  const created: FallbackProject = {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId,
    title: payload.title || 'Untitled Project',
    description: payload.description || '',
    categoryId: payload.categoryId ?? null,
    color: (payload.color as AllowedColorName) || 'Lavender',
    icon: payload.icon || 'folder',
    status: (payload.status as ProjectStatus) || 'active',
    startDate: payload.startDate ?? null,
    deadline: payload.deadline ?? null,
    parentId: payload.parentId ?? null,
    order: payload.order ?? 0,
    notes: payload.notes || [],
    createdAt: now,
    updatedAt: now,
  };
  fallbackProjects.push(created);
  return serializeProject(created);
}

export async function updateProjectForUser(
  userId: string,
  projectId: string,
  patch: Partial<FallbackProject>
): Promise<{ project: ProjectDTO | null; forbidden: boolean }> {
  if (mongoose.connection.readyState === 1) {
    if (!mongoose.Types.ObjectId.isValid(projectId)) {
      return { project: null, forbidden: false };
    }
    const existing = await Project.findById(projectId);
    if (!existing) return { project: null, forbidden: false };
    if (String(existing.userId) !== userId) {
      return { project: null, forbidden: true };
    }
    const updated = await Project.findOneAndUpdate(
      { _id: projectId, userId },
      { $set: patch },
      { new: true, runValidators: true }
    );
    return { project: updated ? serializeProject(updated) : null, forbidden: false };
  }

  const idx = fallbackProjects.findIndex((p) => p.id === projectId);
  if (idx === -1) return { project: null, forbidden: false };
  if (fallbackProjects[idx].userId !== userId) {
    return { project: null, forbidden: true };
  }
  fallbackProjects[idx] = {
    ...fallbackProjects[idx],
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  return { project: serializeProject(fallbackProjects[idx]), forbidden: false };
}

export async function deleteProjectForUser(
  userId: string,
  projectId: string,
  mode: 'deleteTasks' | 'unassignTasks'
): Promise<{ deleted: boolean; forbidden?: boolean; notFound?: boolean; deletedProjectIds?: string[] }> {
  const check = await getProjectByIdForUser(userId, projectId);
  if (check.forbidden) return { deleted: false, forbidden: true };
  if (!check.project) return { deleted: false, notFound: true };

  const allProjects = await listProjectsForUser(userId);
  const descendantIds = getDescendantIds(projectId, allProjects);
  const targetIds = [projectId, ...descendantIds];

  if (mongoose.connection.readyState === 1) {
    if (mode === 'deleteTasks') {
      await Task.deleteMany({ userId, projectId: { $in: targetIds } });
    } else {
      await Task.updateMany(
        { userId, projectId: { $in: targetIds } },
        { $set: { projectId: null } }
      );
    }
    await Project.deleteMany({ userId, _id: { $in: targetIds } });
    return { deleted: true, deletedProjectIds: targetIds };
  }

  const idSet = new Set(targetIds);
  if (mode === 'deleteTasks') {
    for (let i = fallbackTasks.length - 1; i >= 0; i--) {
      if (fallbackTasks[i].userId === userId && fallbackTasks[i].projectId && idSet.has(fallbackTasks[i].projectId!)) {
        fallbackTasks.splice(i, 1);
      }
    }
  } else {
    for (const t of fallbackTasks) {
      if (t.userId === userId && t.projectId && idSet.has(t.projectId)) {
        t.projectId = null;
      }
    }
  }

  for (let i = fallbackProjects.length - 1; i >= 0; i--) {
    if (fallbackProjects[i].userId === userId && idSet.has(fallbackProjects[i].id)) {
      fallbackProjects.splice(i, 1);
    }
  }

  return { deleted: true, deletedProjectIds: targetIds };
}

export async function addProjectNote(
  userId: string,
  projectId: string,
  rawText: unknown
): Promise<{ note?: ProjectNote; project?: ProjectDTO; statusCode?: number; error?: string }> {
  const check = await getProjectByIdForUser(userId, projectId);
  if (check.forbidden) return { statusCode: 403, error: 'Forbidden: Project belongs to another user' };
  if (!check.project) return { statusCode: 404, error: 'Project not found' };

  if (typeof rawText !== 'string') {
    return { statusCode: 400, error: 'Note text must be a string' };
  }
  const text = sanitizeStringValue(rawText).trim();
  if (!text) return { statusCode: 400, error: 'Note text is required' };
  if (text.length > MAX_PROJECT_NOTE_LENGTH) {
    return {
      statusCode: 400,
      error: `Note text exceeds maximum length of ${MAX_PROJECT_NOTE_LENGTH} characters`,
    };
  }
  if (check.project.notes.length >= MAX_PROJECT_NOTES) {
    return { statusCode: 400, error: `Maximum ${MAX_PROJECT_NOTES} notes allowed per project` };
  }

  const now = new Date().toISOString();
  const note: ProjectNote = {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    createdAt: now,
    updatedAt: now,
  };

  const nextNotes = [...check.project.notes, note];
  const updated = await updateProjectForUser(userId, projectId, { notes: nextNotes });
  return { note, project: updated.project || undefined };
}

export async function updateProjectNote(
  userId: string,
  projectId: string,
  noteId: string,
  rawText: unknown
): Promise<{ note?: ProjectNote; project?: ProjectDTO; statusCode?: number; error?: string }> {
  const check = await getProjectByIdForUser(userId, projectId);
  if (check.forbidden) return { statusCode: 403, error: 'Forbidden: Project belongs to another user' };
  if (!check.project) return { statusCode: 404, error: 'Project not found' };

  if (typeof rawText !== 'string') {
    return { statusCode: 400, error: 'Note text must be a string' };
  }
  const text = sanitizeStringValue(rawText).trim();
  if (!text) return { statusCode: 400, error: 'Note text is required' };
  if (text.length > MAX_PROJECT_NOTE_LENGTH) {
    return {
      statusCode: 400,
      error: `Note text exceeds maximum length of ${MAX_PROJECT_NOTE_LENGTH} characters`,
    };
  }

  const idx = check.project.notes.findIndex((n) => n.id === noteId);
  if (idx === -1) return { statusCode: 404, error: 'Note not found' };

  const updatedNote: ProjectNote = {
    ...check.project.notes[idx],
    text,
    updatedAt: new Date().toISOString(),
  };
  const nextNotes = [...check.project.notes];
  nextNotes[idx] = updatedNote;

  const updated = await updateProjectForUser(userId, projectId, { notes: nextNotes });
  return { note: updatedNote, project: updated.project || undefined };
}

export async function deleteProjectNote(
  userId: string,
  projectId: string,
  noteId: string
): Promise<{ deleted?: boolean; project?: ProjectDTO; statusCode?: number; error?: string }> {
  const check = await getProjectByIdForUser(userId, projectId);
  if (check.forbidden) return { statusCode: 403, error: 'Forbidden: Project belongs to another user' };
  if (!check.project) return { statusCode: 404, error: 'Project not found' };

  const nextNotes = check.project.notes.filter((n) => n.id !== noteId);
  if (nextNotes.length === check.project.notes.length) {
    return { statusCode: 404, error: 'Note not found' };
  }

  const updated = await updateProjectForUser(userId, projectId, { notes: nextNotes });
  return { deleted: true, project: updated.project || undefined };
}
