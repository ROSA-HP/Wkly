import {
  AllowedColorName,
  Category,
  CategoryKind,
  ChecklistItem,
  Task,
  TaskCategory,
  TaskPriority,
  TaskStatus,
  WeekStatsSummary,
} from '../types.js';
import { ALLOWED_COLORS } from '../db/models/Task.js';
import { sanitizeStringValue } from '../middleware/securityMiddleware.js';
import {
  computeWeekScheduleStats,
  extractTaskYmd,
  getDayNameFromDateStr,
  getTodayInfo,
  getYmdForDayOfWeek,
  parseTaskDurationMinutes,
} from '../utils/dateUtils.js';

export { computeWeekScheduleStats };

const COLOR_TINT_TO_NAME: Array<{ pattern: RegExp; color: AllowedColorName }> = [
  { pattern: /#ffd1dc|#fce7f3|#ffe4e6/i, color: 'Pink' },
  { pattern: /#bae6fd|#e0f2fe/i, color: 'Blue' },
  { pattern: /#bbf7d0|#dcfce7/i, color: 'Green' },
  { pattern: /#fef08a/i, color: 'Yellow' },
  { pattern: /#e9d5ff|#f3e8ff/i, color: 'Lavender' },
  { pattern: /#fed7aa/i, color: 'Peach' },
  { pattern: /#a7f3d0/i, color: 'Mint' },
  { pattern: /#fecdd3|#fca5a5/i, color: 'Coral' },
  { pattern: /#f5d0fe/i, color: 'Lilac' },
  { pattern: /#e2e8f0/i, color: 'Soft Gray' },
];

export const COLOR_NAME_TO_TINT: Record<AllowedColorName, string> = {
  Pink: 'bg-[#FFD1DC]',
  Blue: 'bg-[#BAE6FD]',
  Green: 'bg-[#BBF7D0]',
  Yellow: 'bg-[#FEF08A]',
  Lavender: 'bg-[#E9D5FF]',
  Peach: 'bg-[#FED7AA]',
  Mint: 'bg-[#A7F3D0]',
  Coral: 'bg-[#FECDD3]',
  Lilac: 'bg-[#F5D0FE]',
  'Soft Gray': 'bg-[#E2E8F0]',
};

export function inferColorNameFromTint(colorTint?: string): AllowedColorName | undefined {
  if (!colorTint) return undefined;
  for (const entry of COLOR_TINT_TO_NAME) {
    if (entry.pattern.test(colorTint)) {
      return entry.color;
    }
  }
  return undefined;
}

export function parseTimeTo24hComponents(
  timeStr?: string,
  isoDate?: string
): { hours: number; minutes: number } {
  if (timeStr && typeof timeStr === 'string') {
    const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const minutes = Math.min(59, Math.max(0, parseInt(match[2], 10) || 0));
      const period = match[3] ? match[3].toUpperCase() : null;
      if (period === 'PM' && hours < 12) hours += 12;
      if (period === 'AM' && hours === 12) hours = 0;
      hours = Math.min(23, Math.max(0, hours));
      return { hours, minutes };
    }
  }

  if (isoDate && typeof isoDate === 'string') {
    const parsed = new Date(isoDate);
    if (!isNaN(parsed.getTime())) {
      return {
        hours: parsed.getUTCHours(),
        minutes: parsed.getUTCMinutes(),
      };
    }
  }

  return { hours: 9, minutes: 0 };
}

export function parseDurationMinutesFromLegacy(rawTask: any): number {
  if (typeof rawTask?.durationMinutes === 'number' && Number.isFinite(rawTask.durationMinutes)) {
    return Math.min(1440, Math.max(1, Math.round(rawTask.durationMinutes)));
  }
  if (
    typeof rawTask?.fixedData?.durationMinutes === 'number' &&
    Number.isFinite(rawTask.fixedData.durationMinutes)
  ) {
    return Math.min(1440, Math.max(1, Math.round(rawTask.fixedData.durationMinutes)));
  }
  const durStr = String(rawTask?.duration || '');
  const minMatch = durStr.match(/(\d+)\s*m/i);
  if (minMatch) {
    return Math.min(1440, Math.max(1, parseInt(minMatch[1], 10)));
  }
  const hrMatch = durStr.match(/(\d+(?:\.\d+)?)\s*h/i);
  if (hrMatch) {
    return Math.min(1440, Math.max(1, Math.round(parseFloat(hrMatch[1]) * 60)));
  }
  const numeric = parseInt(durStr, 10);
  if (!isNaN(numeric) && numeric > 0) {
    return Math.min(1440, Math.max(1, numeric));
  }
  return 60;
}

export function sanitizeChecklistArray(rawList: unknown): ChecklistItem[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .slice(0, 100)
    .map((item: any, idx: number) => {
      if (typeof item === 'string') {
        return {
          id: `chk-${idx}-${Date.now()}`,
          text: sanitizeStringValue(item).trim().slice(0, 300),
          checked: false,
        };
      }
      return {
        id: sanitizeStringValue(String(item?.id ?? `chk-${idx}-${Date.now()}`)).slice(0, 100),
        text: sanitizeStringValue(String(item?.text ?? item?.name ?? item?.label ?? ''))
          .trim()
          .slice(0, 300),
        checked: Boolean(item?.checked ?? item?.completed),
      };
    })
    .filter((item) => item.text.length > 0);
}

function deriveLegacyChecklist(rawTask: any): ChecklistItem[] {
  const fromGoals = rawTask?.goals ?? rawTask?.details?.goals;
  if (Array.isArray(fromGoals) && fromGoals.length > 0) {
    return sanitizeChecklistArray(fromGoals);
  }
  const canvasFields = rawTask?.canvasFields ?? rawTask?.details?.canvasFields;
  if (Array.isArray(canvasFields)) {
    for (const cf of canvasFields) {
      if (cf?.type === 'checklist' && Array.isArray(cf.value) && cf.value.length > 0) {
        return sanitizeChecklistArray(cf.value);
      }
    }
  }
  return [];
}

function legacyCategoryToKind(category?: string): CategoryKind {
  const upper = String(category || 'OTHER').toUpperCase();
  if (upper === 'TRAINING' || upper === 'RECOVERY') return 'training';
  if (upper === 'STUDYING') return 'studying';
  return 'other';
}

export function resolveCategoryIdForTask(
  rawTask: any,
  userCategories: Category[]
): string | null {
  if (rawTask?.categoryId && userCategories.some((c) => c.id === rawTask.categoryId)) {
    return rawTask.categoryId;
  }
  const targetKind = legacyCategoryToKind(rawTask?.category);
  const match = userCategories.find((c) => c.kind === targetKind) || userCategories[0];
  return match ? match.id : null;
}

export function computeLegacyScheduledStartUtc(rawTask: any): Date {
  const ymd =
    extractTaskYmd(rawTask) ||
    getYmdForDayOfWeek((rawTask?.day as any) || getTodayInfo().dayName);
  const { hours, minutes } = parseTimeTo24hComponents(
    rawTask?.fixedData?.startingTime || rawTask?.time,
    rawTask?.date || rawTask?.details?.isoDate
  );
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return new Date(`${ymd}T${hh}:${mm}:00.000Z`);
}

/**
 * Idempotent migration helper: inspects a raw task document (from MongoDB or memory store)
 * and computes any missing Phase 1 additive fields WITHOUT deleting or flattening legacy data.
 */
export function buildIdempotentMigrationPatch(
  rawTask: any,
  userCategories: Category[]
): Record<string, any> | null {
  const patch: Record<string, any> = {};

  // scheduledStart: undefined means legacy unmigrated task; null means explicitly unscheduled
  if (rawTask.scheduledStart === undefined) {
    patch.scheduledStart = computeLegacyScheduledStartUtc(rawTask);
  }

  if (rawTask.durationMinutes === undefined || rawTask.durationMinutes === null) {
    patch.durationMinutes = parseDurationMinutesFromLegacy(rawTask);
  }

  if (rawTask.dueDate === undefined) {
    patch.dueDate = null;
  }

  if (rawTask.status === undefined) {
    patch.status = rawTask.completed ? 'done' : 'todo';
  }

  if (rawTask.priority === undefined) {
    patch.priority = 'medium';
  }

  if (rawTask.checklist === undefined) {
    patch.checklist = deriveLegacyChecklist(rawTask);
  }

  if (rawTask.notes === undefined) {
    const legacyNotes =
      typeof rawTask?.details?.notes === 'string'
        ? sanitizeStringValue(rawTask.details.notes).slice(0, 5000)
        : '';
    patch.notes = legacyNotes;
  }

  if (rawTask.projectId === undefined) {
    patch.projectId = null;
  }

  if (rawTask.categoryId === undefined || rawTask.categoryId === null) {
    const resolvedCatId = resolveCategoryIdForTask(rawTask, userCategories);
    if (resolvedCatId) {
      patch.categoryId = resolvedCatId;
    } else if (rawTask.categoryId === undefined) {
      patch.categoryId = null;
    }
  }

  if (!rawTask.color) {
    const inferredColor =
      rawTask.fixedData?.color ||
      rawTask.details?.color ||
      inferColorNameFromTint(rawTask.colorTint);
    if (inferredColor && ALLOWED_COLORS.includes(inferredColor)) {
      patch.color = inferredColor;
    }
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Unified Task Normalizer used by all GET/POST/PUT task responses.
 * Ensures every returned Task has consistent additive fields while preserving all legacy structures.
 */
export function normalizeTaskForResponse(
  docOrObj: any,
  userCategories: Category[] = []
): Task {
  const raw = typeof docOrObj?.toObject === 'function' ? docOrObj.toObject() : { ...docOrObj };
  const id = raw.id || raw._id?.toString() || '';

  const durationMinutes = parseDurationMinutesFromLegacy(raw);

  let scheduledStartIso: string | null = null;
  if (raw.scheduledStart === null) {
    scheduledStartIso = null;
  } else if (raw.scheduledStart !== undefined) {
    const d = new Date(raw.scheduledStart);
    scheduledStartIso = isNaN(d.getTime()) ? null : d.toISOString();
  } else {
    scheduledStartIso = computeLegacyScheduledStartUtc(raw).toISOString();
  }

  const status: TaskStatus =
    raw.status === 'done' || raw.status === 'in_progress' || raw.status === 'todo'
      ? raw.status
      : raw.completed
      ? 'done'
      : 'todo';
  const completed = status === 'done';

  const priority: TaskPriority =
    raw.priority === 'low' || raw.priority === 'medium' || raw.priority === 'high'
      ? raw.priority
      : 'medium';

  const checklist =
    Array.isArray(raw.checklist) ? sanitizeChecklistArray(raw.checklist) : deriveLegacyChecklist(raw);

  const notes =
    typeof raw.notes === 'string'
      ? raw.notes.slice(0, 5000)
      : typeof raw?.details?.notes === 'string'
      ? raw.details.notes.slice(0, 5000)
      : '';

  const categoryId = resolveCategoryIdForTask(raw, userCategories);

  const resolvedColor: AllowedColorName | undefined =
    raw.color && ALLOWED_COLORS.includes(raw.color)
      ? raw.color
      : raw.fixedData?.color && ALLOWED_COLORS.includes(raw.fixedData.color)
      ? raw.fixedData.color
      : inferColorNameFromTint(raw.colorTint);

  const dueDate =
    typeof raw.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dueDate)
      ? raw.dueDate
      : null;

  const derivedDay =
    scheduledStartIso
      ? getDayNameFromDateStr(scheduledStartIso.slice(0, 10))
      : raw.day || getTodayInfo().dayName;

  const normalizedCategory = String(raw.category || 'OTHER').toUpperCase() as TaskCategory;

  return {
    ...raw,
    id,
    title: raw.title || raw.taskName || 'Untitled Task',
    category: normalizedCategory,
    day: derivedDay,
    time: raw.time || '09:00 AM',
    duration: raw.duration || `${durationMinutes} min`,
    colorTint:
      raw.colorTint ||
      (resolvedColor ? COLOR_NAME_TO_TINT[resolvedColor] : 'bg-[#FEF08A]'),
    color: resolvedColor,
    subtitle: raw.subtitle || '',
    completed,
    status,
    priority,
    scheduledStart: scheduledStartIso,
    durationMinutes,
    dueDate,
    checklist,
    notes,
    projectId: raw.projectId ?? null,
    categoryId,
    emoji: typeof raw.emoji === 'string' ? raw.emoji : '',
  };
}

export { parseTaskDurationMinutes };
