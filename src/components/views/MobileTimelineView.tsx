import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Category, DayOfWeek, Project, Task } from '../../types';
import { COLOR_NAME_THEMES, COLOR_NAME_TO_TINT_CLASS, getTaskTheme } from '../../utils/colorThemes';
import { DayInfo, getWeekNumber } from '../../utils/dateUtils';
import { getDeadlinesForYmd } from '../../utils/projectUtils';
import {
  buildScheduledStartIso,
  formatHourAxisLabel,
  formatMinutesLabel,
  formatTimeRange,
  getTaskChecklistProgress,
  getTaskScheduledWindow,
  getTimelineWeekDays,
  loadTimelineSettings,
  resolveCategoryForTask,
  snapMinutesTo15,
} from '../../utils/timelineUtils';
import { CreateCategoryPayload, QuickAddTaskPayload, TasksPanel } from '../tasks/TasksPanel';

interface MobileTimelineViewProps {
  tasks: Task[];
  scheduledTasks: Task[];
  categories: Category[];
  projects: Project[];
  weekOffset: number;
  onSetWeekOffset: (fn: (prev: number) => number) => void;
  onResetWeekOffset: () => void;
  onSwitchToCards: () => void;
  onTaskClick: (task: Task) => void;
  onQuickCreateScheduledTask: (payload: Omit<Task, 'id'>) => Promise<void> | void;
  onScheduleOrMoveTask: (
    taskId: string,
    patch: Partial<Task>,
    historyLabel: string
  ) => Promise<void> | void;
  onQuickAddUnscheduledTask: (payload: QuickAddTaskPayload) => Promise<void> | void;
  onCreateCategory: (payload: CreateCategoryPayload) => Promise<Category | null>;
  onOpenProjects?: () => void;
  onProjectClick?: (projectId: string) => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
}

const MOBILE_HOUR_HEIGHT = 60;

export function MobileTimelineView({
  tasks,
  scheduledTasks,
  categories,
  projects,
  weekOffset,
  onSetWeekOffset,
  onResetWeekOffset,
  onSwitchToCards,
  onTaskClick,
  onQuickCreateScheduledTask,
  onScheduleOrMoveTask,
  onQuickAddUnscheduledTask,
  onCreateCategory,
  onOpenProjects,
  onProjectClick,
  isDarkMode,
  onToggleDarkMode,
}: MobileTimelineViewProps) {
  const settings = useMemo(() => loadTimelineSettings(), []);
  const weekDays = useMemo(
    () => getTimelineWeekDays(weekOffset, settings),
    [weekOffset, settings]
  );

  const [activeDayIndex, setActiveDayIndex] = useState<number>(() => {
    const idx = weekDays.findIndex((d) => d.isToday);
    return idx !== -1 ? idx : 0;
  });

  useEffect(() => {
    const idx = weekDays.findIndex((d) => d.isToday);
    if (weekOffset === 0 && idx !== -1) {
      setActiveDayIndex(idx);
    } else if (activeDayIndex >= weekDays.length) {
      setActiveDayIndex(0);
    }
  }, [weekDays, weekOffset]);

  const activeDay: DayInfo | undefined = weekDays[activeDayIndex] || weekDays[0];

  // Live "now" time
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  // Swipe left/right between days
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    const dy = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && activeDayIndex < weekDays.length - 1) {
        setActiveDayIndex((i) => i + 1);
      } else if (dx > 0 && activeDayIndex > 0) {
        setActiveDayIndex((i) => i - 1);
      }
    }
  };

  // Tasks for active day from scheduledTasks
  const dayScheduledItems = useMemo(() => {
    if (!activeDay) return [];
    return scheduledTasks
      .map((t) => ({ task: t, win: getTaskScheduledWindow(t) }))
      .filter((item): item is { task: Task; win: NonNullable<ReturnType<typeof getTaskScheduledWindow>> } =>
        Boolean(item.win && item.win.ymd === activeDay.dateStr)
      )
      .sort((a, b) => a.win.startMinutes - b.win.startMinutes);
  }, [scheduledTasks, activeDay]);

  const projectsById = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects]
  );

  // Tasks bottom sheet
  const [isTasksSheetOpen, setIsTasksSheetOpen] = useState(false);

  // Quick-create tap slot state
  const [tapSlotMinute, setTapSlotMinute] = useState<number | null>(null);
  const [tapTitle, setTapTitle] = useState('');
  const [tapCategoryId, setTapCategoryId] = useState<string>(categories[0]?.id || '');
  const [tapSaving, setTapSaving] = useState(false);

  const unscheduledCount = useMemo(
    () => tasks.filter((t) => t.scheduledStart === null).length,
    [tasks]
  );

  const currentWeekNumber = getWeekNumber(activeDay?.dateStr);

  const handleTimelineCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-mobile-block="true"]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = Math.max(0, e.clientY - rect.top);
    const snapped = snapMinutesTo15((relY / MOBILE_HOUR_HEIGHT) * 60);
    setTapSlotMinute(snapped);
    setTapTitle('');
    setTapCategoryId(categories[0]?.id || '');
  };

  const handleTapCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDay || tapSlotMinute === null || !tapTitle.trim() || tapSaving) return;
    setTapSaving(true);
    try {
      const cat = categories.find((c) => c.id === tapCategoryId) || null;
      const legacyCategory: Task['category'] =
        cat?.kind === 'training'
          ? 'TRAINING'
          : cat?.kind === 'studying'
          ? 'STUDYING'
          : 'OTHER';
      const color = cat?.color || 'Lavender';
      const iso = buildScheduledStartIso(activeDay.dateStr, tapSlotMinute);
      await onQuickCreateScheduledTask({
        title: tapTitle.trim(),
        category: legacyCategory,
        categoryId: cat ? cat.id : null,
        color,
        colorTint: COLOR_NAME_TO_TINT_CLASS[color] || 'bg-[#E9D5FF]',
        day: activeDay.name,
        date: iso,
        time: formatMinutesLabel(tapSlotMinute, '12h'),
        duration: '60 min',
        durationMinutes: 60,
        scheduledStart: iso,
        subtitle: cat ? cat.name : legacyCategory,
      });
      setTapSlotMinute(null);
    } finally {
      setTapSaving(false);
    }
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="w-full min-h-screen bg-[#fcf9f8] dark:bg-[#0B0D11] flex flex-col relative font-display"
    >
      {/* Mobile Header */}
      <header className="px-3 py-2 flex items-center justify-between border-b-2 border-black dark:border-[#383F50] bg-white dark:bg-[#161922] gap-2 sticky top-0 z-30">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 bg-[#d8b4fe] dark:bg-[#7c3aed] text-black dark:text-white brutal-border brutal-shadow-sm flex items-center justify-center font-black text-sm">
            W
          </div>
          <div className="flex items-center bg-[#F6F3F2] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg overflow-hidden text-[10px] font-black">
            <button
              type="button"
              onClick={onSwitchToCards}
              className="px-2 py-1 text-slate-700 dark:text-[#D1D5DB] cursor-pointer"
            >
              Cards
            </button>
            <button
              type="button"
              className="px-2 py-1 bg-[#8B5CF6] text-white cursor-default"
            >
              Timeline
            </button>
          </div>
          {onOpenProjects && (
            <button
              type="button"
              onClick={onOpenProjects}
              className="px-2 py-1 bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#E9D5FF] border-2 border-black dark:border-[#383F50] rounded-lg text-[10px] font-black cursor-pointer"
            >
              Projects
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center brutal-border brutal-shadow-sm rounded overflow-hidden bg-[#f6f3f2] dark:bg-[#1E232E]">
            <button
              type="button"
              onClick={() => onSetWeekOffset((p) => p - 1)}
              className="px-1.5 py-0.5 text-xs font-black border-r border-black dark:border-[#383F50] cursor-pointer"
              aria-label="Previous week"
            >
              ◀
            </button>
            <span className="text-[10px] font-black px-1.5 py-0.5 text-slate-900 dark:text-[#F3F4F6]">
              W{currentWeekNumber}
            </span>
            <button
              type="button"
              onClick={() => onSetWeekOffset((p) => p + 1)}
              className="px-1.5 py-0.5 text-xs font-black border-l border-black dark:border-[#383F50] cursor-pointer"
              aria-label="Next week"
            >
              ▶
            </button>
          </div>

          <button
            type="button"
            onClick={onResetWeekOffset}
            title="Today"
            className="w-7 h-7 bg-white dark:bg-[#1E232E] brutal-border brutal-shadow-sm flex items-center justify-center text-xs font-bold cursor-pointer"
          >
            ↻
          </button>

          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="w-7 h-7 bg-white dark:bg-[#1E232E] brutal-border brutal-shadow-sm flex items-center justify-center text-xs font-bold cursor-pointer"
              aria-label="Toggle theme"
            >
              {isDarkMode ? '☀' : '☾'}
            </button>
          )}
        </div>
      </header>

      {/* Day Strip */}
      <nav className="px-2 py-2 border-b-2 border-black dark:border-[#383F50] bg-[#fcf9f8] dark:bg-[#1E232E]">
        <div
          className="grid gap-1"
          style={{ gridTemplateColumns: `repeat(${weekDays.length}, minmax(0, 1fr))` }}
        >
          {weekDays.map((d, idx) => {
            const isActive = idx === activeDayIndex;
            return (
              <button
                key={d.dateStr}
                type="button"
                onClick={() => setActiveDayIndex(idx)}
                className={`flex flex-col items-center py-1 px-0.5 brutal-border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#8B5CF6] text-white brutal-shadow font-black'
                    : 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#D1D5DB] brutal-shadow-sm'
                }`}
              >
                <span className="text-[9px] uppercase font-bold opacity-80">
                  {d.name.slice(0, 3)}
                </span>
                <span className="text-xs font-black flex items-center gap-0.5">
                  {d.date}
                  {d.isToday && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 inline-block" />
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF]">
          <span>
            {activeDay?.name}, {activeDay?.monthShort} {activeDay?.date} · Swipe day ← →
          </span>
          <span>{dayScheduledItems.length} scheduled</span>
        </div>
        {activeDay &&
          (() => {
            const dayDeadlines = getDeadlinesForYmd(projects, activeDay.dateStr);
            if (dayDeadlines.length === 0) return null;
            return (
              <div className="mt-1.5 flex flex-wrap gap-1 px-1">
                {dayDeadlines.map((dp) => {
                  const pTheme = COLOR_NAME_THEMES[dp.color] || COLOR_NAME_THEMES.Lavender;
                  return (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => onProjectClick?.(dp.id)}
                      className={`px-2 py-0.5 rounded border border-black flex items-center gap-1 text-[9.5px] font-black cursor-pointer ${pTheme.cardClasses}`}
                    >
                      <span className="material-symbols-outlined text-[12px] text-rose-600 dark:text-[#FB7185]">
                        flag
                      </span>
                      <span>Deadline: {dp.title}</span>
                    </button>
                  );
                })}
              </div>
            );
          })()}
      </nav>

      {/* Vertical Day Agenda */}
      <main className="flex-1 overflow-y-auto px-2 py-3 pb-24 scrollbar-custom">
        <div
          onClick={handleTimelineCanvasClick}
          style={{ height: `${24 * MOBILE_HOUR_HEIGHT}px` }}
          className={`relative border-2 border-black dark:border-[#383F50] rounded-xl overflow-hidden ${
            activeDay?.isToday ? 'today-canvas-grid' : 'bg-white dark:bg-[#161922]'
          }`}
        >
          {/* Hour Rows */}
          {Array.from({ length: 24 }, (_, hr) => (
            <div
              key={hr}
              style={{ top: `${hr * MOBILE_HOUR_HEIGHT}px`, height: `${MOBILE_HOUR_HEIGHT}px` }}
              className="absolute left-0 right-0 border-b border-black/10 dark:border-white/10 flex pointer-events-none"
            >
              <div className="w-14 shrink-0 px-1.5 py-1 text-[10px] font-mono font-black text-slate-500 dark:text-[#9CA3AF] border-r border-black/10 dark:border-white/10">
                {formatHourAxisLabel(hr, settings.timeFormat)}
              </div>
              <div className="flex-1" />
            </div>
          ))}

          {/* Red Live "Now" Indicator */}
          {activeDay?.isToday && (
            <div
              style={{ top: `${(nowMinutes / 60) * MOBILE_HOUR_HEIGHT}px` }}
              className="absolute left-0 right-0 z-20 flex items-center pointer-events-none"
            >
              <span className="px-1.5 py-0.5 bg-black text-white text-[9px] font-mono font-black rounded-r border border-rose-500">
                {formatMinutesLabel(nowMinutes, settings.timeFormat)}
              </span>
              <div className="flex-1 h-[2px] bg-rose-500" />
            </div>
          )}

          {/* Scheduled Task Blocks */}
          {dayScheduledItems.map(({ task, win }) => {
            const topPx = (win.startMinutes / 60) * MOBILE_HOUR_HEIGHT;
            const heightPx = Math.max(40, (win.durationMinutes / 60) * MOBILE_HOUR_HEIGHT - 2);
            const theme = getTaskTheme(task);
            const cat = resolveCategoryForTask(task, categories);
            const prog = getTaskChecklistProgress(task);
            const proj = task.projectId ? projectsById[task.projectId] : undefined;

            return (
              <div
                key={task.id}
                data-mobile-block="true"
                onClick={(e) => {
                  e.stopPropagation();
                  onTaskClick(task);
                }}
                style={{ top: `${topPx + 1}px`, height: `${heightPx}px` }}
                className={`absolute left-16 right-2 z-10 rounded-lg border-2 ${theme.cardClasses} shadow-[2px_2px_0px_#000] px-2.5 py-1 flex flex-col justify-between overflow-hidden cursor-pointer`}
              >
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    {task.emoji && <span className="text-xs">{task.emoji}</span>}
                    <span className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                      {task.title}
                    </span>
                  </div>
                  <span
                    className={`px-1 py-0.2 border rounded text-[8.5px] font-black uppercase shrink-0 ${theme.badgeClasses}`}
                  >
                    {cat ? cat.name : task.category}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono font-bold text-slate-700 dark:text-[#9CA3AF]">
                  <span>{formatTimeRange(win.startMinutes, win.durationMinutes, settings.timeFormat)}</span>
                  <div className="flex items-center gap-1.5">
                    {proj && <span className="font-sans truncate max-w-[90px]">{proj.title}</span>}
                    {prog.total > 0 && (
                      <span className="px-1 bg-white/90 dark:bg-[#0B0D11] border border-black rounded text-[9px] font-black">
                        {prog.done}/{prog.total}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* Bottom Floating Tasks Sheet Trigger */}
      <div className="fixed bottom-5 right-4 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setIsTasksSheetOpen(true)}
          className="px-4 py-3 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-xl shadow-[4px_4px_0px_#000] font-black text-xs flex items-center gap-1.5 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px] leading-none">checklist</span>
          <span>Tasks ({unscheduledCount})</span>
        </button>
      </div>

      {/* Tap-slot Quick-Create Modal */}
      {tapSlotMinute !== null && activeDay && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-3"
          onClick={() => setTapSlotMinute(null)}
        >
          <form
            onSubmit={handleTapCreateSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[5px_5px_0px_#000] p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-black text-slate-900 dark:text-[#F3F4F6]">
                {activeDay.name.slice(0, 3)} {activeDay.dateStr} ·{' '}
                {formatMinutesLabel(tapSlotMinute, settings.timeFormat)}
              </span>
              <button
                type="button"
                onClick={() => setTapSlotMinute(null)}
                className="text-slate-500 font-black cursor-pointer"
              >
                ✕
              </button>
            </div>
            <input
              type="text"
              value={tapTitle}
              onChange={(e) => setTapTitle(e.target.value)}
              placeholder="Write your task title"
              className="w-full px-3 py-2 rounded-lg neo-input font-bold text-xs"
              autoFocus
              required
            />
            <select
              value={tapCategoryId}
              onChange={(e) => setTapCategoryId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg neo-input font-bold text-xs"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTapSlotMinute(null)}
                className="px-3 py-1.5 rounded-lg border-2 border-black bg-white dark:bg-[#1E232E] font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={tapSaving}
                className="px-4 py-1.5 rounded-lg border-2 border-black bg-[#8B5CF6] text-white font-black"
              >
                Schedule
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tasks Bottom Sheet */}
      {isTasksSheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end"
          onClick={() => setIsTasksSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full h-[78vh] rounded-t-2xl overflow-hidden flex flex-col"
          >
            <TasksPanel
              tasks={tasks}
              categories={categories}
              projects={projects}
              onTaskClick={(task) => {
                setIsTasksSheetOpen(false);
                onTaskClick(task);
              }}
              onQuickAddTask={onQuickAddUnscheduledTask}
              onCreateCategory={onCreateCategory}
              onQuickScheduleToday={(task) => {
                if (!activeDay) return;
                const iso = buildScheduledStartIso(activeDay.dateStr, 9 * 60);
                onScheduleOrMoveTask(
                  task.id,
                  { scheduledStart: iso, date: iso, day: activeDay.name, time: '09:00 AM' },
                  `Scheduled "${task.title}"`
                );
                setIsTasksSheetOpen(false);
              }}
              onCollapse={() => setIsTasksSheetOpen(false)}
              className="flex-1 rounded-b-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
