import React from 'react';
import { Category, Project, Task } from '../../types';
import { COLOR_NAME_THEMES, getTaskTheme } from '../../utils/colorThemes';
import { DayInfo } from '../../utils/dateUtils';
import {
  TimeFormatOption,
  TimelineLaneItem,
  formatTimeRange,
  getTaskChecklistProgress,
  resolveCategoryForTask,
  snapMinutesTo15,
} from '../../utils/timelineUtils';

export const DAY_LABEL_COL_WIDTH = 112;
const BASE_LANE_HEIGHT = 64;
const ROW_PADDING_Y = 8;

export interface ActiveDragPreview {
  taskId: string;
  targetYmd: string;
  startMinutes: number;
  durationMinutes: number;
}

interface TimelineDayRowProps {
  day: DayInfo;
  laneItems: TimelineLaneItem[];
  categories: Category[];
  projectsById: Record<string, Project>;
  deadlineProjects?: Project[];
  startHour: number;
  endHour: number;
  hourWidthPx: number;
  timeFormat: TimeFormatOption;
  nowMinutes: number | null; // non-null only on today's row when within visible range
  activeDragPreview: ActiveDragPreview | null;
  onEmptySlotClick: (day: DayInfo, snappedMinuteOfDay: number) => void;
  onTaskClick: (task: Task) => void;
  onProjectClick?: (projectId: string) => void;
  onStartMoveBlock: (e: React.PointerEvent, task: Task, laneItem: TimelineLaneItem) => void;
  onStartResizeBlock: (e: React.PointerEvent, task: Task, laneItem: TimelineLaneItem) => void;
  onDropPanelTaskOnDay: (taskId: string, day: DayInfo, snappedMinuteOfDay: number) => void;
}

export const TimelineDayRow = React.memo(function TimelineDayRow({
  day,
  laneItems,
  categories,
  projectsById,
  deadlineProjects = [],
  startHour,
  endHour,
  hourWidthPx,
  timeFormat,
  nowMinutes,
  activeDragPreview,
  onEmptySlotClick,
  onTaskClick,
  onProjectClick,
  onStartMoveBlock,
  onStartResizeBlock,
  onDropPanelTaskOnDay,
}: TimelineDayRowProps) {
  const [isExternalDragOver, setIsExternalDragOver] = React.useState(false);

  const visibleStartMin = startHour * 60;
  const visibleEndMin = endHour * 60;
  const totalVisibleHours = Math.max(1, endHour - startHour);
  const gridWidthPx = totalVisibleHours * hourWidthPx;

  const maxLanes = laneItems.reduce((acc, item) => Math.max(acc, item.totalLanes), 1);
  const rowHeightPx = Math.max(82, maxLanes * BASE_LANE_HEIGHT + ROW_PADDING_Y * 2);

  const minuteFromClientX = (clientX: number, rectLeft: number) => {
    const relX = Math.max(0, Math.min(gridWidthPx - 1, clientX - rectLeft));
    const rawMins = visibleStartMin + (relX / hourWidthPx) * 60;
    return snapMinutesTo15(rawMins);
  };

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only trigger empty-slot creation if the click didn't originate on a task block
    if ((e.target as HTMLElement).closest('[data-timeline-block="true"]')) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const snapped = minuteFromClientX(e.clientX, rect.left);
    onEmptySlotClick(day, snapped);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('application/x-wkly-task')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setIsExternalDragOver(true);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsExternalDragOver(false);
    const raw = e.dataTransfer.getData('application/x-wkly-task');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (payload?.taskId) {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const snapped = minuteFromClientX(e.clientX, rect.left);
        onDropPanelTaskOnDay(String(payload.taskId), day, snapped);
      }
    } catch {
      // Ignore malformed DnD payload
    }
  };

  const shortName = day.name.slice(0, 3).toUpperCase();

  return (
    <div
      data-timeline-row-ymd={day.dateStr}
      data-timeline-row-name={day.name}
      style={{ height: `${rowHeightPx}px` }}
      className={`flex border-b-2 border-black dark:border-[#383F50] relative transition-colors ${
        day.isToday
          ? 'today-canvas-grid'
          : 'bg-white dark:bg-[#161922]'
      } ${isExternalDragOver ? 'ring-2 ring-inset ring-[#8B5CF6] bg-[#FAF8FF] dark:bg-[#1E1633]' : ''}`}
    >
      {/* Sticky Left Day Column Header */}
      <div
        style={{ width: `${DAY_LABEL_COL_WIDTH}px`, minWidth: `${DAY_LABEL_COL_WIDTH}px` }}
        className={`sticky left-0 z-20 px-2.5 py-2 border-r-2 border-black dark:border-[#383F50] flex flex-col justify-center shrink-0 ${
          day.isToday
            ? 'bg-[#F3EEFF] dark:bg-[#1A162D] border-r-[#8B5CF6] dark:border-r-[#A855F7]'
            : 'bg-[#FCF9F8] dark:bg-[#1E232E]'
        }`}
      >
        <div className="flex items-center gap-1">
          <span
            className={`text-[10px] font-black tracking-wider uppercase ${
              day.isToday
                ? 'text-[#8B5CF6] dark:text-[#C084FC]'
                : 'text-slate-500 dark:text-[#9CA3AF]'
            }`}
          >
            {shortName}
          </span>
          {day.isToday && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#8B5CF6] dark:bg-[#A855F7] animate-pulse" />
          )}
        </div>
        <div className="flex items-center gap-1.5 mt-0.5">
          <span
            className={`text-lg font-black leading-none ${
              day.isToday
                ? 'text-[#6D28D9] dark:text-[#E9D5FF]'
                : 'text-slate-900 dark:text-[#F3F4F6]'
            }`}
          >
            {day.date}
          </span>
          {day.isToday && (
            <span className="px-1.5 py-0.5 bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11] border border-black dark:border-white rounded text-[8px] font-black uppercase leading-none">
              TODAY
            </span>
          )}
        </div>
        <span className="text-[9px] font-bold text-slate-400 dark:text-[#64748B] mt-0.5">
          {day.monthShort}
        </span>

        {deadlineProjects.length > 0 && (
          <div className="mt-1 space-y-0.5 w-full">
            {deadlineProjects.slice(0, 2).map((dp) => {
              const pTheme = COLOR_NAME_THEMES[dp.color] || COLOR_NAME_THEMES.Lavender;
              return (
                <button
                  key={dp.id}
                  type="button"
                  data-deadline-flag={dp.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    onProjectClick?.(dp.id);
                  }}
                  title={`Deadline: ${dp.title}`}
                  className={`w-full px-1 py-0.5 rounded border border-black flex items-center gap-1 text-left cursor-pointer hover:brightness-95 ${pTheme.cardClasses}`}
                >
                  <span className="material-symbols-outlined text-[11px] leading-none text-rose-600 dark:text-[#FB7185] shrink-0">
                    flag
                  </span>
                  <span className="text-[8.5px] font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                    {dp.title}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Horizontal Time Track */}
      <div
        onClick={handleTrackClick}
        onDragOver={handleDragOver}
        onDragLeave={() => setIsExternalDragOver(false)}
        onDrop={handleDrop}
        style={{ width: `${gridWidthPx}px`, minWidth: `${gridWidthPx}px` }}
        className="relative h-full cursor-crosshair select-none"
      >
        {/* Hour Grid Lines */}
        {Array.from({ length: totalVisibleHours }, (_, idx) => {
          const leftPx = idx * hourWidthPx;
          return (
            <div
              key={idx}
              style={{ left: `${leftPx}px`, width: `${hourWidthPx}px` }}
              className="absolute top-0 bottom-0 border-r border-black/10 dark:border-white/10 pointer-events-none"
            >
              <div className="absolute top-0 bottom-0 left-1/2 border-r border-dashed border-black/5 dark:border-white/5" />
            </div>
          );
        })}

        {/* Red "Now" Vertical Line */}
        {nowMinutes !== null &&
          nowMinutes >= visibleStartMin &&
          nowMinutes <= visibleEndMin && (
            <div
              style={{
                left: `${((nowMinutes - visibleStartMin) / 60) * hourWidthPx}px`,
              }}
              className="absolute top-0 bottom-0 w-[2px] bg-rose-500 z-20 pointer-events-none"
            />
          )}

        {/* Drag / Resize Live Ghost Preview if targeting this day */}
        {activeDragPreview && activeDragPreview.targetYmd === day.dateStr && (
          <div
            style={{
              left: `${Math.max(0, ((activeDragPreview.startMinutes - visibleStartMin) / 60) * hourWidthPx)}px`,
              width: `${Math.max(26, (activeDragPreview.durationMinutes / 60) * hourWidthPx)}px`,
              top: `${ROW_PADDING_Y}px`,
              height: `${BASE_LANE_HEIGHT - 6}px`,
            }}
            className="absolute z-30 rounded-lg border-2 border-dashed border-[#8B5CF6] bg-[#8B5CF6]/15 dark:bg-[#A855F7]/20 pointer-events-none flex items-center px-2"
          >
            <span className="text-[10px] font-mono font-black text-[#6D28D9] dark:text-[#E9D5FF] bg-white/90 dark:bg-[#0B0D11]/90 px-1.5 py-0.5 rounded border border-[#8B5CF6]">
              {formatTimeRange(
                activeDragPreview.startMinutes,
                activeDragPreview.durationMinutes,
                timeFormat
              )}
            </span>
          </div>
        )}

        {/* Scheduled Task Blocks */}
        {laneItems.map((item) => {
          const { task, window: win, lane } = item;
          const isBeingDragged = activeDragPreview?.taskId === task.id;

          const clampedStart = Math.max(win.startMinutes, visibleStartMin);
          const clampedEnd = Math.min(win.endMinutes, visibleEndMin);
          if (clampedEnd <= visibleStartMin || clampedStart >= visibleEndMin) {
            return null;
          }

          const leftPx = ((clampedStart - visibleStartMin) / 60) * hourWidthPx;
          const widthPx = Math.max(44, ((clampedEnd - clampedStart) / 60) * hourWidthPx);
          const topPx = ROW_PADDING_Y + lane * BASE_LANE_HEIGHT;
          const heightPx = BASE_LANE_HEIGHT - 6;

          const theme = getTaskTheme(task);
          const cat = resolveCategoryForTask(task, categories);
          const prog = getTaskChecklistProgress(task);
          const project = task.projectId ? projectsById[task.projectId] : undefined;
          const timeRangeLabel = formatTimeRange(win.startMinutes, win.durationMinutes, timeFormat);

          return (
            <div
              key={task.id}
              data-timeline-block="true"
              data-task-id={task.id}
              onPointerDown={(e) => onStartMoveBlock(e, task, item)}
              onClick={(e) => {
                e.stopPropagation();
                onTaskClick(task);
              }}
              style={{
                left: `${leftPx}px`,
                width: `${widthPx}px`,
                top: `${topPx}px`,
                height: `${heightPx}px`,
              }}
              title={`${task.title} (${timeRangeLabel})`}
              className={`absolute z-10 rounded-lg border-2 ${theme.cardClasses} shadow-[2px_2px_0px_#000] px-2 py-1 flex flex-col justify-between overflow-hidden cursor-grab active:cursor-grabbing select-none group transition-shadow hover:shadow-[3px_3px_0px_#000] hover:z-20 ${
                isBeingDragged ? 'opacity-40' : ''
              }`}
            >
              {/* Top line: category badge + checklist badge */}
              <div className="flex items-center justify-between gap-1 min-w-0">
                <span
                  className={`px-1 py-0.2 border rounded uppercase tracking-wide text-[8.5px] font-black leading-tight truncate ${theme.badgeClasses}`}
                >
                  {cat ? cat.name : task.category}
                </span>

                <div className="flex items-center gap-1 shrink-0">
                  {prog.total > 0 && (
                    <span className="px-1 py-0.2 bg-white/90 dark:bg-[#0B0D11] border border-black dark:border-[#383F50] rounded text-[8.5px] font-mono font-black text-slate-900 dark:text-[#F3F4F6]">
                      {prog.done}/{prog.total}
                    </span>
                  )}
                </div>
              </div>

              {/* Middle line: Emoji + Title */}
              <div className="flex items-center gap-1 min-w-0">
                {task.emoji && <span className="text-[11px] leading-none shrink-0">{task.emoji}</span>}
                <span
                  className={`text-[11px] font-extrabold leading-tight truncate ${
                    task.completed
                      ? 'line-through text-slate-500 dark:text-[#9CA3AF]'
                      : 'text-slate-900 dark:text-[#F3F4F6]'
                  }`}
                >
                  {task.title}
                </span>
              </div>

              {/* Bottom line: Monospace Time Range + optional small Project label */}
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span className="text-[9px] font-mono font-bold text-slate-700 dark:text-[#9CA3AF] truncate">
                  {timeRangeLabel}
                </span>
                {project && widthPx >= 115 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onProjectClick?.(project.id);
                    }}
                    title={`Open project: ${project.title}`}
                    className="text-[8.5px] font-bold text-slate-700 dark:text-[#D1D5DB] hover:underline truncate max-w-[48%] cursor-pointer"
                  >
                    · {project.title}
                  </button>
                )}
              </div>

              {/* Right-edge Resize Handle */}
              <div
                data-resize-handle="true"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onStartResizeBlock(e, task, item);
                }}
                onClick={(e) => e.stopPropagation()}
                title="Drag right edge to resize duration"
                aria-label={`Resize ${task.title}`}
                className="absolute top-0 right-0 bottom-0 w-2.5 cursor-ew-resize flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-black/15 dark:hover:bg-white/20 transition-opacity"
              >
                <span className="w-0.5 h-5 rounded-full bg-black/50 dark:bg-white/60" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
