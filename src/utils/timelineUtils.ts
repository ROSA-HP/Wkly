import { Category, DayOfWeek, Project, Task, TaskStatus } from '../types';
import {
  DAY_NAMES,
  DayInfo,
  extractExercises,
  formatYmd,
  getTodayInfo,
  parseTaskDurationMinutes,
} from './dateUtils';

export type WeekStartOption = 'Monday' | 'Saturday' | 'Sunday';
export type TimeFormatOption = '12h' | '24h';

export interface TimelineSettings {
  weekStartDay: WeekStartOption;
  timeFormat: TimeFormatOption;
  startHour: number; // 0..23
  endHour: number; // 1..24
  showWeekends: boolean;
  zoomLevel: number; // px per hour, e.g. 56..160
}

export const DEFAULT_TIMELINE_SETTINGS: TimelineSettings = {
  weekStartDay: 'Monday',
  timeFormat: '12h',
  startHour: 0,
  endHour: 24,
  showWeekends: true,
  zoomLevel: 96,
};

export const TIMELINE_SETTINGS_STORAGE_KEY = 'wkly_timeline_settings_v1';

export function clampTimelineSettings(raw: Partial<TimelineSettings>): TimelineSettings {
  const weekStartDay: WeekStartOption =
    raw.weekStartDay === 'Saturday' || raw.weekStartDay === 'Sunday' || raw.weekStartDay === 'Monday'
      ? raw.weekStartDay
      : DEFAULT_TIMELINE_SETTINGS.weekStartDay;
  const timeFormat: TimeFormatOption = raw.timeFormat === '24h' ? '24h' : '12h';
  const startHour =
    typeof raw.startHour === 'number' && Number.isFinite(raw.startHour)
      ? Math.max(0, Math.min(22, Math.floor(raw.startHour)))
      : DEFAULT_TIMELINE_SETTINGS.startHour;
  const endHourRaw =
    typeof raw.endHour === 'number' && Number.isFinite(raw.endHour)
      ? Math.max(1, Math.min(24, Math.floor(raw.endHour)))
      : DEFAULT_TIMELINE_SETTINGS.endHour;
  const endHour = Math.max(startHour + 2, endHourRaw);
  const showWeekends = typeof raw.showWeekends === 'boolean' ? raw.showWeekends : true;
  const zoomLevel =
    typeof raw.zoomLevel === 'number' && Number.isFinite(raw.zoomLevel)
      ? Math.max(44, Math.min(180, Math.round(raw.zoomLevel)))
      : DEFAULT_TIMELINE_SETTINGS.zoomLevel;

  return {
    weekStartDay,
    timeFormat,
    startHour,
    endHour,
    showWeekends,
    zoomLevel,
  };
}

export function loadTimelineSettings(storage?: Storage): TimelineSettings {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return { ...DEFAULT_TIMELINE_SETTINGS };
    const raw = store.getItem(TIMELINE_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TIMELINE_SETTINGS };
    return clampTimelineSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TIMELINE_SETTINGS };
  }
}

export function saveTimelineSettings(settings: TimelineSettings, storage?: Storage): void {
  try {
    const store = storage || (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return;
    store.setItem(TIMELINE_SETTINGS_STORAGE_KEY, JSON.stringify(clampTimelineSettings(settings)));
  } catch {
    // Ignore storage quota errors
  }
}

const WEEK_START_TO_JS_DAY: Record<WeekStartOption, number> = {
  Sunday: 0,
  Monday: 1,
  Saturday: 6,
};

/**
 * Generates the visible days of a week based on `weekOffset`, `weekStartDay`, and `showWeekends`.
 */
export function getTimelineWeekDays(
  weekOffset: number = 0,
  settings: Pick<TimelineSettings, 'weekStartDay' | 'showWeekends'> = DEFAULT_TIMELINE_SETTINGS,
  referenceNow: Date = new Date()
): DayInfo[] {
  const todayYmd = formatYmd(referenceNow);
  const startJsDay = WEEK_START_TO_JS_DAY[settings.weekStartDay] ?? 1;

  const anchor = new Date(
    referenceNow.getFullYear(),
    referenceNow.getMonth(),
    referenceNow.getDate(),
    12,
    0,
    0
  );
  const currentJsDay = anchor.getDay();
  const diff = (currentJsDay - startJsDay + 7) % 7;
  anchor.setDate(anchor.getDate() - diff + weekOffset * 7);

  const days: DayInfo[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(anchor);
    d.setDate(anchor.getDate() + i);
    const name: DayOfWeek = DAY_NAMES[d.getDay()];
    if (!settings.showWeekends && (name === 'Saturday' || name === 'Sunday')) {
      continue;
    }
    const dateStr = formatYmd(d);
    days.push({
      name,
      date: d.getDate(),
      dateStr,
      monthShort: d.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
      isToday: dateStr === todayYmd,
    });
  }

  return days;
}

export interface ScheduledTaskWindow {
  ymd: string;
  startMinutes: number; // 0..1439 within day
  durationMinutes: number;
  endMinutes: number;
}

/**
 * Reads scheduling position strictly from `task.scheduledStart` and `task.durationMinutes`.
 * Returns null for unscheduled tasks (`scheduledStart === null` or missing).
 */
export function getTaskScheduledWindow(task: Task): ScheduledTaskWindow | null {
  if (!task.scheduledStart) return null;
  const parsed = new Date(task.scheduledStart);
  if (isNaN(parsed.getTime())) return null;

  const yyyy = parsed.getUTCFullYear();
  const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getUTCDate()).padStart(2, '0');
  const ymd = `${yyyy}-${mm}-${dd}`;
  const startMinutes = parsed.getUTCHours() * 60 + parsed.getUTCMinutes();
  const durationMinutes = parseTaskDurationMinutes(task);
  const endMinutes = Math.min(1440, startMinutes + durationMinutes);

  return {
    ymd,
    startMinutes,
    durationMinutes,
    endMinutes,
  };
}

/**
 * Builds a UTC ISO scheduledStart string for a given YYYY-MM-DD and minute-of-day (0..1425).
 */
export function buildScheduledStartIso(ymd: string, minuteOfDay: number): string {
  const clamped = Math.max(0, Math.min(1425, Math.round(minuteOfDay)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${ymd}T${hh}:${mm}:00.000Z`;
}

export function snapMinutesTo15(minutes: number): number {
  const snapped = Math.round(minutes / 15) * 15;
  return Math.max(0, Math.min(1425, snapped));
}

export function snapDurationTo15(durationMinutes: number): number {
  const snapped = Math.round(durationMinutes / 15) * 15;
  return Math.max(15, Math.min(1440, snapped));
}

export function formatMinutesLabel(minutes: number, format: TimeFormatOption = '12h'): string {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  if (format === '24h') {
    return `${String(h24).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function formatHourAxisLabel(hour24: number, format: TimeFormatOption = '12h'): string {
  const h = ((hour24 % 24) + 24) % 24;
  if (format === '24h') {
    return `${String(h).padStart(2, '0')}:00`;
  }
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${period}`;
}

export function formatTimeRange(
  startMinutes: number,
  durationMinutes: number,
  format: TimeFormatOption = '12h'
): string {
  const endMinutes = Math.min(1440, startMinutes + durationMinutes);
  return `${formatMinutesLabel(startMinutes, format)} – ${formatMinutesLabel(endMinutes, format)}`;
}

export interface TimelineLaneItem {
  task: Task;
  window: ScheduledTaskWindow;
  lane: number;
  totalLanes: number;
}

/**
 * Assigns non-overlapping horizontal lanes to tasks within a single day row.
 * Connected overlapping clusters share the same `totalLanes` count so lane heights stay clean.
 */
export function assignOverlapLanes(
  entries: Array<{ task: Task; window: ScheduledTaskWindow }>
): TimelineLaneItem[] {
  if (entries.length === 0) return [];

  const sorted = [...entries].sort((a, b) => {
    if (a.window.startMinutes !== b.window.startMinutes) {
      return a.window.startMinutes - b.window.startMinutes;
    }
    return b.window.durationMinutes - a.window.durationMinutes;
  });

  // Partition into overlap clusters first so unrelated times don't shrink each other
  const clusters: Array<Array<{ task: Task; window: ScheduledTaskWindow }>> = [];
  let currentCluster: Array<{ task: Task; window: ScheduledTaskWindow }> = [];
  let clusterMaxEnd = -1;

  for (const item of sorted) {
    if (currentCluster.length === 0 || item.window.startMinutes < clusterMaxEnd) {
      currentCluster.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.window.endMinutes);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterMaxEnd = item.window.endMinutes;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const result: TimelineLaneItem[] = [];
  for (const cluster of clusters) {
    const laneEndTimes: number[] = [];
    const assigned: Array<{ task: Task; window: ScheduledTaskWindow; lane: number }> = [];

    for (const item of cluster) {
      let assignedLane = -1;
      for (let l = 0; l < laneEndTimes.length; l++) {
        if (laneEndTimes[l] <= item.window.startMinutes) {
          assignedLane = l;
          laneEndTimes[l] = item.window.endMinutes;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneEndTimes.length;
        laneEndTimes.push(item.window.endMinutes);
      }
      assigned.push({ ...item, lane: assignedLane });
    }

    const totalLanes = Math.max(1, laneEndTimes.length);
    for (const item of assigned) {
      result.push({
        task: item.task,
        window: item.window,
        lane: item.lane,
        totalLanes,
      });
    }
  }

  return result;
}

/**
 * Extracts checklist progress (`done / total`) across checklist, goals, exercises, or canvas checklist fields.
 */
export function getTaskChecklistProgress(task: Task): { done: number; total: number } {
  if (Array.isArray(task.checklist) && task.checklist.length > 0) {
    const done = task.checklist.filter((c) => Boolean(c.checked)).length;
    return { done, total: task.checklist.length };
  }

  const goals = task.details?.goals || task.goals;
  if (Array.isArray(goals) && goals.length > 0) {
    const done = goals.filter((g) => Boolean(g.checked)).length;
    return { done, total: goals.length };
  }

  const exercises = extractExercises(task);
  if (exercises.length > 0) {
    const done = exercises.filter((ex) => Boolean(ex.completed)).length;
    return { done, total: exercises.length };
  }

  const canvasFields = task.canvasFields || task.details?.canvasFields;
  if (Array.isArray(canvasFields)) {
    for (const cf of canvasFields) {
      if (cf?.type === 'checklist' && Array.isArray(cf.value) && cf.value.length > 0) {
        const done = cf.value.filter(
          (item: any) => typeof item === 'object' && Boolean(item?.checked ?? item?.completed)
        ).length;
        return { done, total: cf.value.length };
      }
    }
  }

  return { done: 0, total: 0 };
}

export interface UnscheduledTaskGroups {
  overdue: Task[];
  dueSoon: Task[];
  noDate: Task[];
}

export interface TasksPanelFilters {
  search: string;
  categoryId: string; // 'ALL' or category id
  projectId: string; // 'ALL' or project id or 'NONE'
  status: 'ALL' | TaskStatus;
}

export function filterUnscheduledTasks(tasks: Task[], filters: TasksPanelFilters): Task[] {
  const query = filters.search.trim().toLowerCase();
  return tasks.filter((task) => {
    if (task.scheduledStart !== null) return false;
    if (filters.categoryId !== 'ALL' && task.categoryId !== filters.categoryId) return false;
    if (filters.projectId !== 'ALL') {
      if (filters.projectId === 'NONE') {
        if (task.projectId) return false;
      } else if (task.projectId !== filters.projectId) {
        return false;
      }
    }
    if (filters.status !== 'ALL' && (task.status || 'todo') !== filters.status) return false;
    if (query) {
      const hay = `${task.title || ''} ${task.subtitle || ''} ${task.notes || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });
}

/**
 * Groups unscheduled tasks into Overdue (dueDate < today), Due soon (has dueDate >= today), and No date.
 */
export function groupUnscheduledTasks(
  tasks: Task[],
  todayYmd: string = getTodayInfo().dateStr
): UnscheduledTaskGroups {
  const overdue: Task[] = [];
  const dueSoon: Task[] = [];
  const noDate: Task[] = [];

  for (const task of tasks) {
    if (task.scheduledStart !== null) continue;
    if (!task.dueDate) {
      noDate.push(task);
    } else if (task.dueDate < todayYmd) {
      overdue.push(task);
    } else {
      dueSoon.push(task);
    }
  }

  const byDueDate = (a: Task, b: Task) => (a.dueDate || '').localeCompare(b.dueDate || '');
  overdue.sort(byDueDate);
  dueSoon.sort(byDueDate);

  return { overdue, dueSoon, noDate };
}

/**
 * Parses quick-add text like "Review lab notes #biology-exam" to resolve an optional `#project-name` tag.
 */
export function parseQuickAddInput(
  rawText: string,
  projects: Project[]
): { title: string; projectId: string | null; matchedTag: string | null } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { title: '', projectId: null, matchedTag: null };
  }

  const hashMatches = Array.from(trimmed.matchAll(/(?:^|\s)#([a-zA-Z0-9_-]+)/g));
  let matchedProject: Project | null = null;
  let matchedTag: string | null = null;

  for (const m of hashMatches) {
    const token = m[1].toLowerCase();
    const tokenSpaced = token.replace(/[-_]+/g, ' ');
    const found = projects.find((p) => {
      const pTitle = p.title.toLowerCase();
      const pSlug = pTitle.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const pCompact = pTitle.replace(/[^a-z0-9]+/g, '');
      return (
        pSlug === token ||
        pCompact === token.replace(/[-_]+/g, '') ||
        pTitle === tokenSpaced ||
        pTitle.startsWith(tokenSpaced) ||
        pSlug.startsWith(token)
      );
    });
    if (found) {
      matchedProject = found;
      matchedTag = `#${m[1]}`;
      break;
    }
  }

  let cleanTitle = trimmed;
  if (matchedTag) {
    const escaped = matchedTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleanTitle = cleanTitle.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  }

  return {
    title: cleanTitle || trimmed,
    projectId: matchedProject ? matchedProject.id : null,
    matchedTag,
  };
}

export function computeFitHourWidth(availableGridWidthPx: number, visibleHoursCount: number): number {
  const safeHours = Math.max(2, visibleHoursCount);
  const safeWidth = Math.max(240, availableGridWidthPx);
  return Math.max(36, Math.min(180, Math.floor(safeWidth / safeHours)));
}

export function resolveCategoryForTask(task: Task, categories: Category[]): Category | undefined {
  if (task.categoryId) {
    const byId = categories.find((c) => c.id === task.categoryId);
    if (byId) return byId;
  }
  const upper = String(task.category || 'OTHER').toUpperCase();
  const targetKind =
    upper === 'TRAINING' || upper === 'RECOVERY'
      ? 'training'
      : upper === 'STUDYING'
      ? 'studying'
      : 'other';
  return categories.find((c) => c.kind === targetKind);
}
