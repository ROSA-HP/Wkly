import { DayOfWeek, ExerciseItem } from '../types';

export const DAY_NAMES: DayOfWeek[] = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const WEEK_DAYS_ORDER: DayOfWeek[] = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/**
 * Timezone-safe parsing of YYYY-MM-DD string to year, month, and day
 */
export function parseYmd(dateStr?: string): { year: number; month: number; day: number } | null {
  if (!dateStr) return null;
  const clean = String(dateStr).slice(0, 10);
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return {
    year: parseInt(match[1], 10),
    month: parseInt(match[2], 10), // 1-12
    day: parseInt(match[3], 10), // 1-31
  };
}

/**
 * Timezone-safe creation of Date object at midday (12:00:00) to avoid any DST / midnight day-shifting
 */
export function parseYmdToLocalDate(dateStr?: string): Date {
  const parts = parseYmd(dateStr);
  if (parts) {
    return new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
  }
  if (dateStr) {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}

/**
 * Returns YYYY-MM-DD formatted string in local time
 */
export function formatYmd(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Autonomously returns current day name and YYYY-MM-DD date string
 */
export function getTodayInfo(): {
  dayName: DayOfWeek;
  dateStr: string;
  dateNumber: number;
} {
  const now = new Date();
  const dayName = DAY_NAMES[now.getDay()];
  return {
    dayName,
    dateStr: formatYmd(now),
    dateNumber: now.getDate(),
  };
}

/**
 * Returns Monday of the week containing the given date (at midday to avoid timezone shifts)
 */
export function getMondayOfWeek(d: Date = new Date()): Date {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const day = date.getDay(); // 0 is Sunday, 1 is Monday ... 6 is Saturday
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

export interface DayInfo {
  name: DayOfWeek;
  date: number; // day of month, e.g. 4
  dateStr: string; // YYYY-MM-DD, e.g. '2026-10-04'
  monthShort: string; // e.g. 'OCT'
  isToday: boolean;
}

/**
 * Autonomously generates the 7 days (Monday -> Sunday) of the week,
 * offset by `offsetWeeks` from the current real week.
 */
export function getWeekDays(offsetWeeks: number = 0): DayInfo[] {
  const now = new Date();
  const todayYmd = formatYmd(now);

  const currentMonday = getMondayOfWeek(now);
  if (offsetWeeks !== 0) {
    currentMonday.setDate(currentMonday.getDate() + offsetWeeks * 7);
  }

  return WEEK_DAYS_ORDER.map((name, i) => {
    const dayDate = new Date(currentMonday);
    dayDate.setDate(currentMonday.getDate() + i);

    const dateStr = formatYmd(dayDate);
    const monthShort = dayDate
      .toLocaleString('en-US', { month: 'short' })
      .toUpperCase();
    const isToday = dateStr === todayYmd;

    return {
      name,
      date: dayDate.getDate(),
      dateStr,
      monthShort,
      isToday,
    };
  });
}

/**
 * Autonomously returns the YYYY-MM-DD for any DayOfWeek in the current week (or offset week)
 */
export function getYmdForDayOfWeek(dayName: DayOfWeek, offsetWeeks: number = 0): string {
  const monday = getMondayOfWeek(new Date());
  if (offsetWeeks !== 0) {
    monday.setDate(monday.getDate() + offsetWeeks * 7);
  }
  const idx = WEEK_DAYS_ORDER.indexOf(dayName);
  if (idx === -1) {
    return formatYmd(new Date());
  }
  const target = new Date(monday);
  target.setDate(monday.getDate() + idx);
  return formatYmd(target);
}

/**
 * Autonomously returns a map of all 7 days of the week to their YYYY-MM-DD strings
 */
export function getCurrentWeekDayToYmd(offsetWeeks: number = 0): Record<DayOfWeek, string> {
  const days = getWeekDays(offsetWeeks);
  const result = {} as Record<DayOfWeek, string>;
  for (const d of days) {
    result[d.name] = d.dateStr;
  }
  return result;
}

/**
 * Converts a YYYY-MM-DD or ISO string to DayOfWeek autonomously and timezone-safely
 */
export function getDayNameFromDateStr(dateStr?: string): DayOfWeek {
  if (!dateStr) return getTodayInfo().dayName;
  const parts = parseYmd(dateStr);
  if (parts) {
    const d = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
    return DAY_NAMES[d.getDay()] || 'Sunday';
  }
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    return DAY_NAMES[d.getDay()] || 'Sunday';
  }
  return getTodayInfo().dayName;
}

/**
 * Formats a date label for pills, e.g. 'Sun, Oct 04'
 */
export function formatDayShortLabel(dateStrOrDayName?: string): string {
  if (!dateStrOrDayName) {
    const today = getTodayInfo();
    return formatDayShortLabel(today.dateStr);
  }

  // If it's already a day name, convert to its date string for this week
  if (DAY_NAMES.includes(dateStrOrDayName as DayOfWeek)) {
    const ymd = getYmdForDayOfWeek(dateStrOrDayName as DayOfWeek);
    return formatDayShortLabel(ymd);
  }

  const parts = parseYmd(dateStrOrDayName);
  if (parts) {
    const d = new Date(parts.year, parts.month - 1, parts.day, 12, 0, 0);
    const shortDay = d.toLocaleString('en-US', { weekday: 'short' });
    const shortMonth = d.toLocaleString('en-US', { month: 'short' });
    const dayNum = String(d.getDate()).padStart(2, '0');
    return `${shortDay}, ${shortMonth} ${dayNum}`;
  }

  const d = new Date(dateStrOrDayName);
  if (!isNaN(d.getTime())) {
    const shortDay = d.toLocaleString('en-US', { weekday: 'short' });
    const shortMonth = d.toLocaleString('en-US', { month: 'short' });
    const dayNum = String(d.getDate()).padStart(2, '0');
    return `${shortDay}, ${shortMonth} ${dayNum}`;
  }

  return dateStrOrDayName;
}

/**
 * Checks whether a given date matches an expected day of week
 */
export function doesDateMatchDay(dateStr: string, expectedDay: DayOfWeek): boolean {
  return getDayNameFromDateStr(dateStr) === expectedDay;
}

/**
 * Safely extracts a YYYY-MM-DD date string from any task object across all supported fields
 */
export function extractTaskYmd(task?: {
  date?: string;
  details?: { isoDate?: string; date?: string; [key: string]: any };
  fixedData?: { day?: string; [key: string]: any };
}): string | null {
  if (!task) return null;
  const candidates = [
    task.date,
    task.fixedData?.day,
    task.details?.date,
    task.details?.isoDate,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const match = c.trim().match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) {
        return match[1];
      }
    }
  }
  return null;
}

/**
 * Returns the YYYY-MM-DD for targetDay within the same week as referenceDateStr
 */
export function getYmdForDayInSameWeek(targetDay: DayOfWeek, referenceDateStr?: string): string {
  let refDate = new Date();
  if (referenceDateStr) {
    const parsed = parseYmd(referenceDateStr);
    if (parsed) {
      refDate = new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0);
    }
  }
  const monday = getMondayOfWeek(refDate);
  const idx = WEEK_DAYS_ORDER.indexOf(targetDay);
  if (idx === -1) return formatYmd(refDate);
  const target = new Date(monday);
  target.setDate(monday.getDate() + idx);
  return formatYmd(target);
}

/**
 * Returns the 7 days of the week containing referenceDateStr
 */
export function getWeekDaysForDate(referenceDateStr?: string): DayInfo[] {
  let refDate = new Date();
  if (referenceDateStr) {
    const parsed = parseYmd(referenceDateStr);
    if (parsed) {
      refDate = new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0);
    }
  }
  const monday = getMondayOfWeek(refDate);
  const todayYmd = formatYmd(new Date());

  return WEEK_DAYS_ORDER.map((name, i) => {
    const dayDate = new Date(monday);
    dayDate.setDate(monday.getDate() + i);

    const dateStr = formatYmd(dayDate);
    const monthShort = dayDate
      .toLocaleString('en-US', { month: 'short' })
      .toUpperCase();
    const isToday = dateStr === todayYmd;

    return {
      name,
      date: dayDate.getDate(),
      dateStr,
      monthShort,
      isToday,
    };
  });
}

/**
 * Calculates standard ISO week number (1-53) for any date or YYYY-MM-DD string
 */
export function getWeekNumber(dateInput?: string | Date): number {
  let target: Date;
  if (!dateInput) {
    target = new Date();
  } else if (typeof dateInput === 'string') {
    const parsed = parseYmd(dateInput);
    if (parsed) {
      target = new Date(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0);
    } else {
      target = new Date(dateInput);
    }
  } else {
    target = new Date(dateInput.valueOf());
  }

  if (isNaN(target.getTime())) return 42;

  // Thursday in current week decides the year
  const dayNr = (target.getDay() + 6) % 7;
  target.setDate(target.getDate() - dayNr + 3);
  const firstThursday = target.valueOf();
  target.setMonth(0, 1);
  if (target.getDay() !== 4) {
    target.setMonth(0, 1 + ((4 - target.getDay()) + 7) % 7);
  }
  return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
}

/**
 * Bulletproof extractor for exercises and drills from any task representation.
 * Supports details.exercises, root exercises, canvas fields, goals, and subtitle drill counts.
 */
export function extractExercises(task: any): ExerciseItem[] {
  if (!task) return [];

  let details = task.details;
  if (typeof details === 'string') {
    try {
      details = JSON.parse(details);
    } catch {
      details = {};
    }
  }

  // 1. Array from details.exercises
  const fromDetails = details?.exercises;
  if (Array.isArray(fromDetails) && fromDetails.length > 0) {
    return fromDetails.map((ex: any, idx: number) => ({
      id: ex.id ?? `drill-${task.id || 't'}-${idx + 1}`,
      name: ex.name || `Drill ${idx + 1}`,
      desc: ex.desc || 'Target load / velocity',
      weight: ex.weight || '',
      sets: Number(ex.sets) || 3,
      reps: Number(ex.reps) || 10,
      rpe: ex.rpe || 'RPE 8.0',
      rpeColor: ex.rpeColor || 'bg-yellow-100 text-yellow-900',
      completed: Boolean(ex.completed),
    }));
  }

  // 2. Array from task.exercises directly
  const fromRoot = task.exercises;
  if (Array.isArray(fromRoot) && fromRoot.length > 0) {
    return fromRoot.map((ex: any, idx: number) => ({
      id: ex.id ?? `drill-${task.id || 't'}-${idx + 1}`,
      name: ex.name || `Drill ${idx + 1}`,
      desc: ex.desc || 'Target load / velocity',
      weight: ex.weight || '',
      sets: Number(ex.sets) || 3,
      reps: Number(ex.reps) || 10,
      rpe: ex.rpe || 'RPE 8.0',
      rpeColor: ex.rpeColor || 'bg-yellow-100 text-yellow-900',
      completed: Boolean(ex.completed),
    }));
  }

  // 3. Array from canvasFields if created via dynamic canvas
  const canvasFields = task.canvasFields || details?.canvasFields;
  if (Array.isArray(canvasFields)) {
    for (const cf of canvasFields) {
      if (cf && Array.isArray(cf.value) && cf.value.length > 0) {
        const isDrillOrChecklist =
          cf.type === 'checklist' ||
          /drill|exercise|workout|diagnostic/i.test(cf.label || '') ||
          /drill|exercise/i.test(cf.subtitle || '');
        if (isDrillOrChecklist) {
          return cf.value.map((item: any, idx: number) => ({
            id: item.id ?? `drill-${idx + 1}`,
            name: typeof item === 'string' ? item : item.text || item.label || `Drill ${idx + 1}`,
            desc: item.desc || cf.label || 'Target load / velocity',
            sets: Number(item.sets) || 3,
            reps: Number(item.reps) || 10,
            rpe: item.rpe || 'RPE 8.0',
            rpeColor: item.rpeColor || 'bg-yellow-100 text-yellow-900',
            completed: Boolean(item.checked ?? item.completed),
          }));
        }
      }
    }
  }

  // 4. Array from goals if category is TRAINING or subtitle indicates drills
  const goals = task.goals || details?.goals;
  if (
    Array.isArray(goals) &&
    goals.length > 0 &&
    (task.category === 'TRAINING' || /drill/i.test(task.subtitle || ''))
  ) {
    return goals.map((g: any, idx: number) => ({
      id: g.id ?? `drill-${idx + 1}`,
      name: g.text || g.name || `Drill ${idx + 1}`,
      desc: 'Target load / velocity',
      sets: 3,
      reps: 10,
      rpe: 'RPE 8.0',
      rpeColor: 'bg-yellow-100 text-yellow-900',
      completed: Boolean(g.checked ?? g.completed),
    }));
  }

  // 5. Match drill count in subtitle or title (e.g. "3 Drills Scheduled", "3 Drills", "3 drills")
  const textToScan = `${task.subtitle || ''} ${task.title || ''}`;
  const match = textToScan.match(/(\d+)\s+drills?/i);
  if (match) {
    const count = parseInt(match[1], 10);
    if (count > 0 && count <= 50) {
      return Array.from({ length: count }, (_, idx) => ({
        id: `drill-${task.id || 'gen'}-${idx + 1}`,
        name: `Drill ${idx + 1}`,
        desc: 'Target load / velocity',
        sets: 3,
        reps: 10,
        rpe: 'RPE 8.0',
        rpeColor: 'bg-yellow-100 text-yellow-900',
        completed: false,
      }));
    }
  }

  return [];
}

/**
 * Extracts duration in minutes from durationMinutes, fixedData.durationMinutes, or legacy duration string.
 */
export function parseTaskDurationMinutes(task: {
  durationMinutes?: number;
  duration?: string;
  fixedData?: { durationMinutes?: number };
}): number {
  if (typeof task?.durationMinutes === 'number' && Number.isFinite(task.durationMinutes)) {
    return Math.min(1440, Math.max(1, Math.round(task.durationMinutes)));
  }
  if (
    typeof task?.fixedData?.durationMinutes === 'number' &&
    Number.isFinite(task.fixedData.durationMinutes)
  ) {
    return Math.min(1440, Math.max(1, Math.round(task.fixedData.durationMinutes)));
  }
  const durStr = String(task?.duration || '');
  const minMatch = durStr.match(/(\d+)\s*m/i);
  if (minMatch) return Math.min(1440, Math.max(1, parseInt(minMatch[1], 10)));
  const hrMatch = durStr.match(/(\d+(?:\.\d+)?)\s*h/i);
  if (hrMatch) return Math.min(1440, Math.max(1, Math.round(parseFloat(hrMatch[1]) * 60)));
  const num = parseInt(durStr, 10);
  return !isNaN(num) && num > 0 ? Math.min(1440, Math.max(1, num)) : 60;
}

/**
 * Computes real scheduled blocks and hours scheduled for a given YYYY-MM-DD range
 * from the normalized `scheduledStart` and `durationMinutes` fields (with legacy date fallback).
 */
export function computeWeekScheduleStats(
  tasks: Array<{
    scheduledStart?: string | null;
    durationMinutes?: number;
    duration?: string;
    date?: string;
    fixedData?: { day?: string; durationMinutes?: number };
    details?: { isoDate?: string; date?: string };
  }>,
  fromYmd?: string,
  toYmd?: string
): {
  weekStart: string;
  weekEnd: string;
  blocks: number;
  hoursScheduled: number;
  minutesScheduled: number;
} {
  const defaultWeek = getWeekDays(0);
  const weekStart = fromYmd || defaultWeek[0].dateStr;
  const weekEnd = toYmd || defaultWeek[6].dateStr;

  const startMs = new Date(`${weekStart}T00:00:00.000Z`).getTime();
  const endMs = new Date(`${weekEnd}T23:59:59.999Z`).getTime();

  let blocks = 0;
  let minutesScheduled = 0;

  for (const task of tasks) {
    if (task.scheduledStart === null) continue;
    let ms: number;
    if (task.scheduledStart) {
      ms = new Date(task.scheduledStart).getTime();
    } else {
      const ymd = extractTaskYmd(task);
      if (!ymd) continue;
      ms = new Date(`${ymd}T12:00:00.000Z`).getTime();
    }
    if (isNaN(ms) || ms < startMs || ms > endMs) continue;
    blocks += 1;
    minutesScheduled += parseTaskDurationMinutes(task);
  }

  return {
    weekStart,
    weekEnd,
    blocks,
    minutesScheduled,
    hoursScheduled: Math.round((minutesScheduled / 60) * 10) / 10,
  };
}

