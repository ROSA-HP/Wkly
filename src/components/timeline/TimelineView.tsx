import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AllowedColorName, Category, DayOfWeek, Project, Task } from '../../types';
import {
  ALLOWED_COLOR_LIST,
  COLOR_NAME_THEMES,
  COLOR_NAME_TO_TINT_CLASS,
  getCategoryMaterialIcon,
} from '../../utils/colorThemes';
import { getWeekNumber } from '../../utils/dateUtils';
import { getDeadlinesForYmd } from '../../utils/projectUtils';
import {
  TimelineLaneItem,
  TimelineSettings,
  assignOverlapLanes,
  buildScheduledStartIso,
  computeFitHourWidth,
  formatHourAxisLabel,
  formatMinutesLabel,
  getTaskScheduledWindow,
  getTimelineWeekDays,
  loadTimelineSettings,
  parseQuickAddInput,
  saveTimelineSettings,
  snapDurationTo15,
  snapMinutesTo15,
} from '../../utils/timelineUtils';
import { CreateCategoryPayload, QuickAddTaskPayload, TasksPanel } from '../tasks/TasksPanel';
import { ActiveDragPreview, DAY_LABEL_COL_WIDTH, TimelineDayRow } from './TimelineDayRow';
import { TimelineSettingsPopover } from './TimelineSettingsPopover';

interface TimelineViewProps {
  tasks: Task[];
  scheduledTasks?: Task[];
  categories: Category[];
  projects: Project[];
  weekOffset: number;
  onSetWeekOffset: (updater: (prev: number) => number) => void;
  onResetWeekOffset: () => void;
  onBackToCards: () => void;
  onTaskClick: (task: Task) => void;
  onQuickCreateScheduledTask: (payload: Omit<Task, 'id'>) => Promise<void> | void;
  onOpenFullBuilderAtSlot: (day: DayOfWeek, dateStr: string, timeStr: string) => void;
  onScheduleOrMoveTask: (
    taskId: string,
    patch: Partial<Task>,
    historyLabel: string
  ) => Promise<void> | void;
  onQuickAddUnscheduledTask: (payload: QuickAddTaskPayload) => Promise<void> | void;
  onCreateCategory: (payload: CreateCategoryPayload) => Promise<Category | null>;
  onProjectClick?: (projectId: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  isLoading?: boolean;
}

interface SlotCreateState {
  dayName: DayOfWeek;
  dateStr: string;
  startMinutes: number;
}

export function TimelineView({
  tasks,
  scheduledTasks,
  categories,
  projects,
  weekOffset,
  onSetWeekOffset,
  onResetWeekOffset,
  onBackToCards,
  onTaskClick,
  onQuickCreateScheduledTask,
  onOpenFullBuilderAtSlot,
  onScheduleOrMoveTask,
  onQuickAddUnscheduledTask,
  onCreateCategory,
  onProjectClick,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  isLoading = false,
}: TimelineViewProps) {
  const [settings, setSettings] = useState<TimelineSettings>(() => loadTimelineSettings());
  const [showSettings, setShowSettings] = useState(false);
  const [isTasksPanelOpen, setIsTasksPanelOpen] = useState(true);

  // Live "now" time updating every minute
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowDate(new Date());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const updateSettings = useCallback((next: TimelineSettings) => {
    setSettings(next);
    saveTimelineSettings(next);
  }, []);

  const weekDays = useMemo(
    () => getTimelineWeekDays(weekOffset, settings),
    [weekOffset, settings]
  );
  const startDay = weekDays[0];
  const endDay = weekDays[weekDays.length - 1];
  const weekRangeLabel =
    startDay && endDay
      ? `${startDay.monthShort} ${String(startDay.date).padStart(2, '0')} – ${endDay.monthShort} ${String(endDay.date).padStart(2, '0')}, ${startDay.dateStr.slice(0, 4)}`
      : '';
  const currentWeekNumber = startDay ? getWeekNumber(startDay.dateStr) : 1;

  const projectsById = useMemo(
    () => Object.fromEntries(projects.map((p) => [p.id, p])),
    [projects]
  );

  // Group scheduled tasks strictly by scheduledStart UTC date within the visible week
  const lanesByDayYmd = useMemo(() => {
    const sourceTasks = scheduledTasks ?? tasks;
    const map: Record<string, TimelineLaneItem[]> = {};
    for (const d of weekDays) {
      map[d.dateStr] = [];
    }

    const bucket: Record<string, Array<{ task: Task; window: NonNullable<ReturnType<typeof getTaskScheduledWindow>> }>> = {};
    for (const d of weekDays) bucket[d.dateStr] = [];

    for (const task of sourceTasks) {
      const win = getTaskScheduledWindow(task);
      if (!win) continue;
      if (bucket[win.ymd]) {
        bucket[win.ymd].push({ task, window: win });
      }
    }

    for (const d of weekDays) {
      map[d.dateStr] = assignOverlapLanes(bucket[d.dateStr]);
    }
    return map;
  }, [scheduledTasks, tasks, weekDays]);

  const nowMinutes = useMemo(
    () => nowDate.getHours() * 60 + nowDate.getMinutes(),
    [nowDate]
  );
  const nowLabel = useMemo(
    () => formatMinutesLabel(nowMinutes, settings.timeFormat),
    [nowMinutes, settings.timeFormat]
  );
  const hasTodayInView = weekDays.some((d) => d.isToday);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const tasksPanelWrapperRef = useRef<HTMLDivElement>(null);
  const settingsAnchorRef = useRef<HTMLDivElement>(null);
  const hasAutoScrolledRef = useRef(false);

  // Auto-scroll horizontally to "now" line on initial load when current week is visible
  useEffect(() => {
    if (hasAutoScrolledRef.current) return;
    if (!hasTodayInView) return;
    const scroller = scrollContainerRef.current;
    if (!scroller) return;

    const visibleStartMin = settings.startHour * 60;
    if (nowMinutes < visibleStartMin || nowMinutes > settings.endHour * 60) return;

    const nowOffsetPx = ((nowMinutes - visibleStartMin) / 60) * settings.zoomLevel;
    const viewportGridWidth = Math.max(200, scroller.clientWidth - DAY_LABEL_COL_WIDTH);
    const targetScrollLeft = Math.max(0, nowOffsetPx - viewportGridWidth * 0.35);
    scroller.scrollLeft = targetScrollLeft;
    hasAutoScrolledRef.current = true;
  }, [hasTodayInView, nowMinutes, settings.startHour, settings.endHour, settings.zoomLevel]);

  // Close settings popover on outside click / Escape
  useEffect(() => {
    if (!showSettings) return;
    const onDown = (e: MouseEvent) => {
      if (settingsAnchorRef.current && !settingsAnchorRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSettings(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showSettings]);

  // Pointer Drag / Resize state
  const [activeDragPreview, setActiveDragPreview] = useState<ActiveDragPreview | null>(null);
  const [isOverTasksPanel, setIsOverTasksPanel] = useState(false);
  const suppressNextBlockClickRef = useRef(false);

  const handleStartMoveBlock = useCallback(
    (e: React.PointerEvent, task: Task, laneItem: TimelineLaneItem) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement).closest('[data-resize-handle="true"]')) return;

      const startClientX = e.clientX;
      const startClientY = e.clientY;
      const initialStartMin = laneItem.window.startMinutes;
      const durationMinutes = laneItem.window.durationMinutes;
      const initialYmd = laneItem.window.ymd;

      let hasMoved = false;
      let latestYmd = initialYmd;
      let latestStartMin = initialStartMin;
      let latestOverPanel = false;

      const onPointerMove = (moveEvt: PointerEvent) => {
        const dx = moveEvt.clientX - startClientX;
        const dy = moveEvt.clientY - startClientY;
        if (!hasMoved && Math.hypot(dx, dy) < 6) {
          return;
        }
        hasMoved = true;

        // Check if cursor is hovering over Tasks panel to unschedule
        const panelEl = tasksPanelWrapperRef.current;
        if (panelEl) {
          const pr = panelEl.getBoundingClientRect();
          if (
            moveEvt.clientX >= pr.left &&
            moveEvt.clientX <= pr.right &&
            moveEvt.clientY >= pr.top &&
            moveEvt.clientY <= pr.bottom
          ) {
            latestOverPanel = true;
            setIsOverTasksPanel(true);
            setActiveDragPreview(null);
            return;
          }
        }
        latestOverPanel = false;
        setIsOverTasksPanel(false);

        const deltaMinutes = (dx / settings.zoomLevel) * 60;
        const maxStart = Math.max(0, 1440 - durationMinutes);
        latestStartMin = Math.min(maxStart, snapMinutesTo15(initialStartMin + deltaMinutes));

        // Find day row under pointer Y
        const rowNodes = document.querySelectorAll<HTMLElement>('[data-timeline-row-ymd]');
        let foundYmd = latestYmd;
        rowNodes.forEach((node) => {
          const r = node.getBoundingClientRect();
          if (moveEvt.clientY >= r.top && moveEvt.clientY <= r.bottom) {
            const ymdAttr = node.getAttribute('data-timeline-row-ymd');
            if (ymdAttr) foundYmd = ymdAttr;
          }
        });
        latestYmd = foundYmd;

        setActiveDragPreview({
          taskId: task.id,
          targetYmd: latestYmd,
          startMinutes: latestStartMin,
          durationMinutes,
        });
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        setActiveDragPreview(null);
        setIsOverTasksPanel(false);

        if (!hasMoved) return;

        suppressNextBlockClickRef.current = true;
        window.setTimeout(() => {
          suppressNextBlockClickRef.current = false;
        }, 120);

        if (latestOverPanel) {
          onScheduleOrMoveTask(
            task.id,
            { scheduledStart: null },
            `Unscheduled "${task.title}"`
          );
          return;
        }

        if (latestYmd !== initialYmd || latestStartMin !== initialStartMin) {
          const targetDay = weekDays.find((d) => d.dateStr === latestYmd);
          const nextIso = buildScheduledStartIso(latestYmd, latestStartMin);
          const nextTime12 = formatMinutesLabel(latestStartMin, '12h');
          onScheduleOrMoveTask(
            task.id,
            {
              scheduledStart: nextIso,
              date: nextIso,
              time: nextTime12,
              ...(targetDay ? { day: targetDay.name } : {}),
            },
            `Moved "${task.title}"`
          );
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    },
    [settings.zoomLevel, weekDays, onScheduleOrMoveTask]
  );

  const handleStartResizeBlock = useCallback(
    (e: React.PointerEvent, task: Task, laneItem: TimelineLaneItem) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startClientX = e.clientX;
      const initialDuration = laneItem.window.durationMinutes;
      const startMin = laneItem.window.startMinutes;
      const ymd = laneItem.window.ymd;
      let latestDuration = initialDuration;
      let hasResized = false;

      const onPointerMove = (moveEvt: PointerEvent) => {
        const dx = moveEvt.clientX - startClientX;
        if (!hasResized && Math.abs(dx) < 4) return;
        hasResized = true;
        const deltaMins = (dx / settings.zoomLevel) * 60;
        const maxPossible = Math.max(15, 1440 - startMin);
        latestDuration = Math.min(maxPossible, snapDurationTo15(initialDuration + deltaMins));
        setActiveDragPreview({
          taskId: task.id,
          targetYmd: ymd,
          startMinutes: startMin,
          durationMinutes: latestDuration,
        });
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        setActiveDragPreview(null);

        if (!hasResized) return;
        suppressNextBlockClickRef.current = true;
        window.setTimeout(() => {
          suppressNextBlockClickRef.current = false;
        }, 120);

        if (latestDuration !== initialDuration) {
          onScheduleOrMoveTask(
            task.id,
            {
              durationMinutes: latestDuration,
              duration: `${latestDuration} min`,
            },
            `Resized "${task.title}"`
          );
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
    },
    [settings.zoomLevel, onScheduleOrMoveTask]
  );

  const handleTaskBlockClick = useCallback(
    (task: Task) => {
      if (suppressNextBlockClickRef.current) return;
      onTaskClick(task);
    },
    [onTaskClick]
  );

  // Drop unscheduled task from Tasks panel onto a day row
  const handleDropPanelTaskOnDay = useCallback(
    (taskId: string, day: { name: DayOfWeek; dateStr: string }, snappedMinuteOfDay: number) => {
      const targetTask = tasks.find((t) => t.id === taskId);
      const nextIso = buildScheduledStartIso(day.dateStr, snappedMinuteOfDay);
      const nextTime12 = formatMinutesLabel(snappedMinuteOfDay, '12h');
      onScheduleOrMoveTask(
        taskId,
        {
          scheduledStart: nextIso,
          date: nextIso,
          day: day.name,
          time: nextTime12,
        },
        `Scheduled "${targetTask?.title || 'Task'}"`
      );
    },
    [tasks, onScheduleOrMoveTask]
  );

  // Quick-Create modal state when clicking an empty slot
  const [slotCreate, setSlotCreate] = useState<SlotCreateState | null>(null);
  const [slotTitle, setSlotTitle] = useState('');
  const [slotDuration, setSlotDuration] = useState(60);
  const [slotCategoryId, setSlotCategoryId] = useState<string>('');
  const [slotColor, setSlotColor] = useState<AllowedColorName>('Lavender');
  const [slotSaving, setSlotSaving] = useState(false);

  const openSlotQuickCreate = useCallback(
    (day: { name: DayOfWeek; dateStr: string }, snappedMinuteOfDay: number) => {
      const defaultCat = categories[0];
      setSlotCreate({
        dayName: day.name,
        dateStr: day.dateStr,
        startMinutes: snappedMinuteOfDay,
      });
      setSlotTitle('');
      setSlotDuration(60);
      setSlotCategoryId(defaultCat ? defaultCat.id : '');
      setSlotColor(defaultCat ? defaultCat.color : 'Lavender');
    },
    [categories]
  );

  const handleSlotQuickCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slotCreate || !slotTitle.trim() || slotSaving) return;
    setSlotSaving(true);
    try {
      const parsed = parseQuickAddInput(slotTitle.trim(), projects);
      const chosenCat = categories.find((c) => c.id === slotCategoryId) || null;
      const legacyCategory: Task['category'] =
        chosenCat?.kind === 'training'
          ? 'TRAINING'
          : chosenCat?.kind === 'studying'
          ? 'STUDYING'
          : 'OTHER';
      const iso = buildScheduledStartIso(slotCreate.dateStr, slotCreate.startMinutes);
      const time12 = formatMinutesLabel(slotCreate.startMinutes, '12h');

      await onQuickCreateScheduledTask({
        title: parsed.title,
        category: legacyCategory,
        categoryId: chosenCat ? chosenCat.id : null,
        color: slotColor,
        colorTint: COLOR_NAME_TO_TINT_CLASS[slotColor] || 'bg-[#E9D5FF]',
        day: slotCreate.dayName,
        date: iso,
        time: time12,
        duration: `${slotDuration} min`,
        durationMinutes: slotDuration,
        scheduledStart: iso,
        projectId: parsed.projectId,
        subtitle: chosenCat ? chosenCat.name : legacyCategory,
      });
      setSlotCreate(null);
    } finally {
      setSlotSaving(false);
    }
  };

  // Zoom controls
  const handleZoomOut = () => {
    updateSettings({
      ...settings,
      zoomLevel: Math.max(44, settings.zoomLevel - 14),
    });
  };
  const handleZoomIn = () => {
    updateSettings({
      ...settings,
      zoomLevel: Math.min(180, settings.zoomLevel + 14),
    });
  };
  const handleZoomFit = () => {
    const scroller = scrollContainerRef.current;
    const avail = scroller ? scroller.clientWidth - DAY_LABEL_COL_WIDTH - 4 : 1000;
    const fitWidth = computeFitHourWidth(avail, settings.endHour - settings.startHour);
    updateSettings({
      ...settings,
      zoomLevel: fitWidth,
    });
    if (scroller) scroller.scrollLeft = 0;
  };

  const totalVisibleHours = Math.max(2, settings.endHour - settings.startHour);
  const gridWidthPx = totalVisibleHours * settings.zoomLevel;
  const visibleStartMin = settings.startHour * 60;
  const visibleEndMin = settings.endHour * 60;
  const nowVisible =
    hasTodayInView && nowMinutes >= visibleStartMin && nowMinutes <= visibleEndMin;
  const nowOffsetPx = ((nowMinutes - visibleStartMin) / 60) * settings.zoomLevel;

  return (
    <div className="flex-1 flex gap-4 p-4 sm:p-5 pb-20 sm:pb-20 h-[calc(100vh-116px)] min-h-[540px] overflow-hidden font-display">
      {/* Main Kindr-Style Horizontal Calendar Card */}
      <div className="flex-1 min-w-0 flex flex-col bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] overflow-hidden">
        {/* Kindr Toolbar */}
        <div className="px-3.5 py-2.5 bg-[#F6F3F2] dark:bg-[#1E232E] border-b-2 border-black dark:border-[#383F50] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {/* Left: Back button + Title + Week range + Today */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onBackToCards}
              title="Back to Cards view"
              aria-label="Back to Cards view"
              className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#10141C] text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer"
            >
              <span className="material-symbols-outlined text-[17px] leading-none">arrow_back</span>
            </button>

            <div className="flex items-center gap-1.5 mr-1">
              <h2 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-[#F3F4F6]">
                Timeline
              </h2>
              <span className="px-1.5 py-0.5 bg-black dark:bg-[#383F50] text-white text-[9px] font-black rounded uppercase">
                W{currentWeekNumber}
              </span>
            </div>

            <div className="flex items-center bg-white dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] overflow-hidden text-xs font-bold">
              <button
                type="button"
                onClick={() => onSetWeekOffset((p) => p - 1)}
                title="Previous Week"
                aria-label="Timeline Previous Week"
                className="px-2 py-1 hover:bg-slate-100 dark:hover:bg-[#2A3346] border-r-2 border-black dark:border-[#383F50] text-slate-900 dark:text-[#F3F4F6] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  chevron_left
                </span>
              </button>
              <span className="px-2.5 py-1 text-[11px] font-extrabold text-slate-900 dark:text-[#F3F4F6] whitespace-nowrap">
                {weekRangeLabel}
              </span>
              <button
                type="button"
                onClick={() => onSetWeekOffset((p) => p + 1)}
                title="Next Week"
                aria-label="Timeline Next Week"
                className="px-2 py-1 hover:bg-slate-100 dark:hover:bg-[#2A3346] border-l-2 border-black dark:border-[#383F50] text-slate-900 dark:text-[#F3F4F6] cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  chevron_right
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={onResetWeekOffset}
              className={`px-2.5 py-1 rounded-lg border-2 text-[11px] font-black shadow-[2px_2px_0px_#000] cursor-pointer transition-colors ${
                weekOffset === 0
                  ? 'bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#E9D5FF] border-black dark:border-[#A855F7]'
                  : 'bg-[#8B5CF6] text-white border-black hover:bg-[#7C3AED]'
              }`}
            >
              Today
            </button>
          </div>

          {/* Right: Undo/Redo, Zoom - / Fit / +, Settings, Tasks Toggle */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Undo / Redo */}
            <div className="flex items-center bg-white dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] overflow-hidden">
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                className="px-2 py-1 text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] border-r-2 border-black dark:border-[#383F50] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed flex items-center"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">undo</span>
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
                className="px-2 py-1 text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed flex items-center"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">redo</span>
              </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex items-center bg-white dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] overflow-hidden text-[11px] font-black">
              <button
                type="button"
                onClick={handleZoomOut}
                title="Zoom Out"
                aria-label="Zoom Out"
                className="px-2 py-1 text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] border-r-2 border-black dark:border-[#383F50] cursor-pointer"
              >
                −
              </button>
              <button
                type="button"
                onClick={handleZoomFit}
                title="Fit visible hours to width"
                className="px-2.5 py-1 text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] cursor-pointer"
              >
                Fit
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                title="Zoom In"
                aria-label="Zoom In"
                className="px-2 py-1 text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] border-l-2 border-black dark:border-[#383F50] cursor-pointer"
              >
                +
              </button>
            </div>

            {/* Settings Popover Trigger */}
            <div className="relative" ref={settingsAnchorRef}>
              <button
                type="button"
                onClick={() => setShowSettings((prev) => !prev)}
                title="Timeline Settings"
                aria-label="Timeline Settings"
                className={`w-8 h-8 rounded-lg border-2 flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer transition-colors ${
                  showSettings
                    ? 'bg-[#8B5CF6] text-white border-black dark:border-white'
                    : 'bg-white dark:bg-[#10141C] text-slate-900 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-100 dark:hover:bg-[#2A3346]'
                }`}
              >
                <span className="material-symbols-outlined text-[16px] leading-none">tune</span>
              </button>

              {showSettings && (
                <TimelineSettingsPopover
                  settings={settings}
                  onChange={updateSettings}
                  onClose={() => setShowSettings(false)}
                />
              )}
            </div>

            {/* Expand Tasks Panel button when collapsed */}
            {!isTasksPanelOpen && (
              <button
                type="button"
                onClick={() => setIsTasksPanelOpen(true)}
                className="px-2.5 py-1.5 rounded-lg border-2 border-black dark:border-[#A855F7] bg-[#E9D5FF] dark:bg-[#2E1850] text-slate-900 dark:text-[#F3F4F6] text-[11px] font-black shadow-[2px_2px_0px_#000] flex items-center gap-1 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  left_panel_open
                </span>
                <span>Tasks</span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Horizontal Time Grid */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-auto scrollbar-custom relative bg-[#FCF9F8] dark:bg-[#0B0D11]"
        >
          {isLoading ? (
            <div className="p-6 space-y-3 animate-pulse">
              {Array.from({ length: 5 }).map((_, i) => (
                <div
                  key={i}
                  className="h-16 rounded-lg border-2 border-black/15 dark:border-[#383F50] bg-slate-100 dark:bg-[#161922]"
                />
              ))}
            </div>
          ) : (
            <div style={{ minWidth: `${DAY_LABEL_COL_WIDTH + gridWidthPx}px` }} className="relative">
              {/* Top Time Axis Header (Sticky Top) */}
              <div className="sticky top-0 z-30 flex bg-[#FCF9F8] dark:bg-[#1E232E] border-b-2 border-black dark:border-[#383F50]">
                {/* Sticky Top-Left Corner */}
                <div
                  style={{ width: `${DAY_LABEL_COL_WIDTH}px`, minWidth: `${DAY_LABEL_COL_WIDTH}px` }}
                  className="sticky left-0 z-40 px-2.5 py-2 border-r-2 border-black dark:border-[#383F50] bg-[#FCF9F8] dark:bg-[#1E232E] flex items-center justify-between text-[10px] font-black uppercase text-slate-500 dark:text-[#9CA3AF]"
                >
                  <span>DAY</span>
                  <span className="material-symbols-outlined text-[13px] leading-none">
                    schedule
                  </span>
                </div>

                {/* Hour Labels */}
                <div
                  style={{ width: `${gridWidthPx}px`, minWidth: `${gridWidthPx}px` }}
                  className="relative h-8 flex items-center select-none"
                >
                  {Array.from({ length: totalVisibleHours }, (_, idx) => {
                    const hr = settings.startHour + idx;
                    return (
                      <div
                        key={hr}
                        style={{
                          left: `${idx * settings.zoomLevel}px`,
                          width: `${settings.zoomLevel}px`,
                        }}
                        className="absolute top-0 bottom-0 border-r border-black/10 dark:border-white/10 px-1.5 flex items-center text-[10px] font-mono font-black text-slate-600 dark:text-[#9CA3AF]"
                      >
                        {formatHourAxisLabel(hr, settings.timeFormat)}
                      </div>
                    );
                  })}

                  {/* Black Current-Time Pill over Red "Now" Line */}
                  {nowVisible && (
                    <div
                      style={{ left: `${nowOffsetPx}px` }}
                      className="absolute bottom-0.5 -translate-x-1/2 z-40 px-1.5 py-0.5 rounded bg-black text-white text-[9.5px] font-mono font-black whitespace-nowrap shadow-xs border border-rose-500"
                    >
                      {nowLabel}
                    </div>
                  )}
                </div>
              </div>

              {/* Day Rows */}
              <div className="relative">
                {weekDays.map((day) => (
                  <TimelineDayRow
                    key={day.dateStr}
                    day={day}
                    laneItems={lanesByDayYmd[day.dateStr] || []}
                    categories={categories}
                    projectsById={projectsById}
                    deadlineProjects={getDeadlinesForYmd(projects, day.dateStr)}
                    startHour={settings.startHour}
                    endHour={settings.endHour}
                    hourWidthPx={settings.zoomLevel}
                    timeFormat={settings.timeFormat}
                    nowMinutes={nowVisible ? nowMinutes : null}
                    activeDragPreview={activeDragPreview}
                    onEmptySlotClick={openSlotQuickCreate}
                    onTaskClick={handleTaskBlockClick}
                    onProjectClick={onProjectClick}
                    onStartMoveBlock={handleStartMoveBlock}
                    onStartResizeBlock={handleStartResizeBlock}
                    onDropPanelTaskOnDay={handleDropPanelTaskOnDay}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right-Hand Collapsible Tasks Panel */}
      {isTasksPanelOpen && (
        <div
          ref={tasksPanelWrapperRef}
          className={`w-80 xl:w-[340px] shrink-0 flex flex-col min-h-0 transition-all ${
            isOverTasksPanel ? 'ring-3 ring-[#8B5CF6] rounded-xl' : ''
          }`}
        >
          <TasksPanel
            tasks={tasks}
            categories={categories}
            projects={projects}
            isLoading={isLoading}
            onTaskClick={onTaskClick}
            onQuickAddTask={onQuickAddUnscheduledTask}
            onCreateCategory={onCreateCategory}
            onUnscheduleTask={(taskId) => {
              const target = tasks.find((t) => t.id === taskId);
              onScheduleOrMoveTask(
                taskId,
                { scheduledStart: null },
                `Unscheduled "${target?.title || 'Task'}"`
              );
            }}
            onQuickScheduleToday={(task) => {
              const today = weekDays.find((d) => d.isToday) || weekDays[0];
              if (!today) return;
              const iso = buildScheduledStartIso(today.dateStr, 9 * 60);
              onScheduleOrMoveTask(
                task.id,
                {
                  scheduledStart: iso,
                  date: iso,
                  day: today.name,
                  time: '09:00 AM',
                },
                `Scheduled "${task.title}"`
              );
            }}
            onCollapse={() => setIsTasksPanelOpen(false)}
            className="flex-1 h-full"
          />
        </div>
      )}

      {/* Quick-Create Slot Modal when clicking an empty slot on the Timeline */}
      {slotCreate && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Schedule Task"
          onClick={() => setSlotCreate(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#161922] border-[2.5px] border-black dark:border-[#383F50] rounded-xl shadow-[6px_6px_0px_#000] overflow-hidden animate-in zoom-in-95 duration-150"
          >
            <div className="px-4 py-3 bg-[#F6F3F2] dark:bg-[#1E232E] border-b-2 border-black dark:border-[#383F50] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-[#8B5CF6] text-white border border-black rounded text-[10px] font-black uppercase">
                  {slotCreate.dayName.slice(0, 3)} · {slotCreate.dateStr}
                </span>
                <span className="font-mono text-xs font-black text-slate-900 dark:text-[#F3F4F6]">
                  {formatMinutesLabel(slotCreate.startMinutes, settings.timeFormat)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSlotCreate(null)}
                className="w-7 h-7 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#10141C] flex items-center justify-center cursor-pointer"
                aria-label="Close quick schedule"
              >
                <span className="material-symbols-outlined text-[16px]">close</span>
              </button>
            </div>

            <form onSubmit={handleSlotQuickCreateSubmit} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF] mb-1">
                  Task Title (optional #project)
                </label>
                <input
                  type="text"
                  value={slotTitle}
                  onChange={(e) => setSlotTitle(e.target.value)}
                  placeholder="e.g. Track Speed Endurance #summer-training"
                  className="w-full px-3 py-2 rounded-lg neo-input text-xs font-bold"
                  autoFocus
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF] mb-1">
                    Category
                  </label>
                  <select
                    value={slotCategoryId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSlotCategoryId(id);
                      const cat = categories.find((c) => c.id === id);
                      if (cat) setSlotColor(cat.color);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg neo-input text-xs font-bold cursor-pointer"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF] mb-1">
                    Duration (mins)
                  </label>
                  <select
                    value={slotDuration}
                    onChange={(e) => setSlotDuration(Number(e.target.value))}
                    className="w-full px-2.5 py-2 rounded-lg neo-input text-xs font-bold cursor-pointer"
                  >
                    {[15, 30, 45, 60, 75, 90, 120, 180].map((m) => (
                      <option key={m} value={m}>
                        {m} min
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-[#9CA3AF] mb-1.5">
                  Task Color
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {ALLOWED_COLOR_LIST.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setSlotColor(c)}
                      title={c}
                      className={`w-6 h-6 rounded-full border-2 border-black ${
                        COLOR_NAME_THEMES[c].swatchBg
                      } cursor-pointer ${
                        slotColor === c ? 'ring-2 ring-black dark:ring-white ring-offset-1' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t-2 border-black/10 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    const target = slotCreate;
                    setSlotCreate(null);
                    onOpenFullBuilderAtSlot(
                      target.dayName,
                      target.dateStr,
                      formatMinutesLabel(target.startMinutes, '12h')
                    );
                  }}
                  className="px-3 py-1.5 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-800 dark:text-[#F3F4F6] text-[11px] font-black flex items-center gap-1 cursor-pointer hover:bg-slate-100"
                >
                  <span className="material-symbols-outlined text-[14px] leading-none">
                    {getCategoryMaterialIcon(categories.find((c) => c.id === slotCategoryId))}
                  </span>
                  <span>Full Form...</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSlotCreate(null)}
                    className="px-3 py-1.5 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-800 dark:text-[#F3F4F6] text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={slotSaving}
                    className="px-4 py-1.5 rounded-lg border-2 border-black bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
                  >
                    {slotSaving ? 'Saving...' : 'Schedule'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
