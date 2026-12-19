import React, { useEffect, useState } from 'react';
import { Project, Task } from '../../types';
import { COLOR_NAME_THEMES, COLOR_NAME_TO_TINT_CLASS } from '../../utils/colorThemes';
import { formatYmd, getDayNameFromDateStr, parseTaskDurationMinutes } from '../../utils/dateUtils';
import { buildScheduledStartIso, formatMinutesLabel } from '../../utils/timelineUtils';
import { ClockTimePicker } from '../modals/ClockTimePicker';
import { ModalContainer } from '../modals/ModalContainer';

interface ScheduleTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  project?: Project | null;
  onSchedule: (taskId: string, patch: Partial<Task>, historyLabel: string) => Promise<void> | void;
}

function parseTime12hToMinutes(rawTime: string): number {
  const m = rawTime.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return 9 * 60;
  let h = parseInt(m[1], 10);
  const mins = parseInt(m[2], 10) || 0;
  const period = m[3]?.toUpperCase();
  if (period === 'PM' && h < 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;
  return Math.max(0, Math.min(1425, h * 60 + mins));
}

export function ScheduleTaskModal({
  isOpen,
  onClose,
  task,
  project,
  onSchedule,
}: ScheduleTaskModalProps) {
  const [dateYmd, setDateYmd] = useState<string>(() => formatYmd(new Date()));
  const [timeStr, setTimeStr] = useState<string>('09:00 AM');
  const [durationStr, setDurationStr] = useState<string>('60 min');
  const [applyProjectColor, setApplyProjectColor] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!task || !isOpen) return;
    if (task.scheduledStart) {
      const ymd = task.scheduledStart.slice(0, 10);
      const parsed = new Date(task.scheduledStart);
      if (!isNaN(parsed.getTime())) {
        const mins = parsed.getUTCHours() * 60 + parsed.getUTCMinutes();
        const label = formatMinutesLabel(mins, '12h');
        const [hm, per] = label.split(' ');
        const [hh, mm] = hm.split(':');
        setTimeStr(`${hh.padStart(2, '0')}:${mm} ${per}`);
      } else {
        setTimeStr(task.time || '09:00 AM');
      }
      setDateYmd(ymd);
    } else {
      setDateYmd(task.dueDate || formatYmd(new Date()));
      setTimeStr(task.time || '09:00 AM');
    }
    const mins = parseTaskDurationMinutes(task);
    setDurationStr(`${mins} min`);
    setApplyProjectColor(Boolean(project));
  }, [task, project, isOpen]);

  if (!task) return null;

  const projectTheme = project
    ? COLOR_NAME_THEMES[project.color] || COLOR_NAME_THEMES.Lavender
    : null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateYmd || isSaving) return;
    setIsSaving(true);
    try {
      const startMinutes = parseTime12hToMinutes(timeStr);
      const iso = buildScheduledStartIso(dateYmd, startMinutes);
      const durationDigits = parseInt(durationStr.replace(/\D/g, ''), 10);
      const durationMinutes =
        Number.isFinite(durationDigits) && durationDigits >= 5
          ? Math.min(1440, durationDigits)
          : 60;
      const dayName = getDayNameFromDateStr(dateYmd) || task.day;

      const patch: Partial<Task> = {
        scheduledStart: iso,
        date: iso,
        day: dayName,
        time: timeStr,
        duration: `${durationMinutes} min`,
        durationMinutes,
      };

      if (project && applyProjectColor) {
        patch.color = project.color;
        patch.colorTint = COLOR_NAME_TO_TINT_CLASS[project.color] || task.colorTint;
      }

      await onSchedule(task.id, patch, `Scheduled "${task.title}" on ${dateYmd}`);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const handleUnschedule = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      await onSchedule(
        task.id,
        { scheduledStart: null },
        `Moved "${task.title}" to unscheduled`
      );
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalContainer
      isOpen={isOpen}
      onClose={onClose}
      title="Schedule Task"
      badge={
        <span className="px-2 py-0.5 text-[10px] font-black uppercase bg-[#8B5CF6] text-white border-2 border-black rounded">
          SCHEDULE ON CALENDAR
        </span>
      }
      subtitle={task.title}
    >
      <form onSubmit={handleConfirm} className="p-4 sm:p-5 space-y-4 font-display">
        <div className="p-3 bg-[#FCF9F8] dark:bg-[#10141C] border-2 border-black dark:border-[#383F50] rounded-lg">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
            Task
          </div>
          <div className="text-sm font-black text-slate-900 dark:text-[#F3F4F6] mt-0.5">
            {task.title}
          </div>
        </div>

        <div>
          <label
            htmlFor="schedule-task-date"
            className="block text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-[#F3F4F6] mb-1"
          >
            Calendar Date
          </label>
          <input
            id="schedule-task-date"
            type="date"
            value={dateYmd}
            onChange={(e) => setDateYmd(e.target.value)}
            required
            className="w-full px-3 py-2 bg-[#FCF9F8] dark:bg-[#10141C] text-slate-900 dark:text-[#F1F5F9] border-2 border-black dark:border-[#383F50] rounded-lg text-xs font-black font-mono neo-box-sm outline-none focus:border-[#8B5CF6]"
          />
        </div>

        <ClockTimePicker
          timeValue={timeStr}
          durationValue={durationStr}
          onChangeTime={setTimeStr}
          onChangeDuration={setDurationStr}
        />

        {project && projectTheme && (
          <label className="flex items-center gap-2.5 p-2.5 bg-[#F6F3F2] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg cursor-pointer select-none">
            <input
              type="checkbox"
              checked={applyProjectColor}
              onChange={(e) => setApplyProjectColor(e.target.checked)}
              className="w-4 h-4 accent-[#8B5CF6]"
            />
            <span className={`w-4 h-4 rounded border border-black ${projectTheme.swatchBg}`} />
            <span className="text-xs font-bold text-slate-800 dark:text-[#F3F4F6]">
              Appear on Calendar in <strong className="font-black">{project.title}</strong> color (
              {project.color})
            </span>
          </label>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t-2 border-black/10 dark:border-white/10">
          <div>
            {task.scheduledStart && (
              <button
                type="button"
                onClick={handleUnschedule}
                disabled={isSaving}
                className="px-3 py-2 text-xs font-black text-rose-700 dark:text-[#FB7185] bg-rose-50 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-lg shadow-[2px_2px_0px_#000] hover:bg-rose-100 cursor-pointer"
              >
                Unschedule
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-black bg-white dark:bg-[#1E232E] text-slate-800 dark:text-[#F3F4F6] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !dateYmd}
              className="px-4 py-2 text-xs font-black uppercase bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-lg shadow-[2px_2px_0px_#000] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[15px] leading-none">
                event_available
              </span>
              <span>{isSaving ? 'Scheduling...' : 'Schedule Task'}</span>
            </button>
          </div>
        </div>
      </form>
    </ModalContainer>
  );
}
