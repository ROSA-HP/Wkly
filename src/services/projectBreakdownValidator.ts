import { sanitizeStringValue } from '../middleware/securityMiddleware.js';
import { CategoryKind } from '../types.js';

export const MAX_AI_BREAKDOWN_SUBPROJECTS = 12;
export const MAX_AI_BREAKDOWN_TASKS = 40;
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface AiBreakdownSubProjectItem {
  title: string;
  deadline: string | null;
}

export interface AiBreakdownTaskItem {
  title: string;
  subProjectIndex: number | null;
  durationMinutes: number;
  categoryKind: CategoryKind;
}

export interface AiBreakdownResult {
  subProjects: AiBreakdownSubProjectItem[];
  tasks: AiBreakdownTaskItem[];
}

const ALLOWED_KINDS = new Set<CategoryKind>(['training', 'studying', 'other']);

function stripHtmlAndControlChars(raw: string, maxLen: number): string {
  const sanitized = sanitizeStringValue(raw)
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return sanitized.slice(0, maxLen);
}

/**
 * Strictly validates and whitelists AI-generated project breakdown JSON before it ever reaches the UI or DB.
 * Rejects malformed root objects, unknown/empty structures, or out-of-range references.
 */
export function validateAiBreakdownOutput(
  rawPayload: unknown,
  fallbackKind: CategoryKind = 'other'
): { ok: true; data: AiBreakdownResult } | { ok: false; error: string } {
  let parsed = rawPayload;
  if (typeof parsed === 'string') {
    const trimmed = parsed.trim();
    if (!trimmed) {
      return { ok: false, error: 'AI breakdown response was empty.' };
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: 'AI breakdown response was not valid JSON.' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'AI breakdown must be a JSON object with subProjects and tasks.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.subProjects) || !Array.isArray(obj.tasks)) {
    return { ok: false, error: 'AI breakdown must contain subProjects and tasks arrays.' };
  }

  const subProjects: AiBreakdownSubProjectItem[] = [];
  for (const rawSub of obj.subProjects.slice(0, MAX_AI_BREAKDOWN_SUBPROJECTS)) {
    if (!rawSub || typeof rawSub !== 'object' || Array.isArray(rawSub)) {
      return { ok: false, error: 'Each sub-project entry must be an object.' };
    }
    const subObj = rawSub as Record<string, unknown>;
    if (typeof subObj.title !== 'string') {
      return { ok: false, error: 'Each sub-project must include a string title.' };
    }
    const cleanTitle = stripHtmlAndControlChars(subObj.title, 160);
    if (!cleanTitle) {
      return { ok: false, error: 'Sub-project title cannot be empty.' };
    }

    let deadline: string | null = null;
    if (subObj.deadline !== undefined && subObj.deadline !== null && subObj.deadline !== '') {
      if (typeof subObj.deadline !== 'string' || !YMD_RE.test(subObj.deadline.trim())) {
        return {
          ok: false,
          error: `Sub-project "${cleanTitle}" has invalid deadline format (expected YYYY-MM-DD or null).`,
        };
      }
      deadline = subObj.deadline.trim();
    }

    subProjects.push({ title: cleanTitle, deadline });
  }

  const tasks: AiBreakdownTaskItem[] = [];
  for (const rawTask of obj.tasks.slice(0, MAX_AI_BREAKDOWN_TASKS)) {
    if (!rawTask || typeof rawTask !== 'object' || Array.isArray(rawTask)) {
      return { ok: false, error: 'Each task entry must be an object.' };
    }
    const tObj = rawTask as Record<string, unknown>;
    if (typeof tObj.title !== 'string') {
      return { ok: false, error: 'Each task must include a string title.' };
    }
    const cleanTitle = stripHtmlAndControlChars(tObj.title, 180);
    if (!cleanTitle) {
      return { ok: false, error: 'Task title cannot be empty.' };
    }

    let subProjectIndex: number | null = null;
    if (tObj.subProjectIndex !== undefined && tObj.subProjectIndex !== null) {
      if (
        typeof tObj.subProjectIndex !== 'number' ||
        !Number.isInteger(tObj.subProjectIndex) ||
        tObj.subProjectIndex < 0 ||
        tObj.subProjectIndex >= subProjects.length
      ) {
        return {
          ok: false,
          error: `Task "${cleanTitle}" references an out-of-range subProjectIndex.`,
        };
      }
      subProjectIndex = tObj.subProjectIndex;
    }

    const rawDuration = Number(tObj.durationMinutes);
    const durationMinutes = Number.isFinite(rawDuration)
      ? Math.min(480, Math.max(5, Math.round(rawDuration)))
      : 60;

    const rawKind =
      typeof tObj.categoryKind === 'string'
        ? (tObj.categoryKind.trim().toLowerCase() as CategoryKind)
        : fallbackKind;
    const categoryKind: CategoryKind = ALLOWED_KINDS.has(rawKind) ? rawKind : fallbackKind;

    tasks.push({
      title: cleanTitle,
      subProjectIndex,
      durationMinutes,
      categoryKind,
    });
  }

  if (subProjects.length === 0 && tasks.length === 0) {
    return { ok: false, error: 'AI breakdown returned no sub-projects or tasks.' };
  }

  return {
    ok: true,
    data: { subProjects, tasks },
  };
}
