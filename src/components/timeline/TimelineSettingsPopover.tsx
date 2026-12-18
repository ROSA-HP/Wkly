import React from 'react';
import {
  DEFAULT_TIMELINE_SETTINGS,
  TimeFormatOption,
  TimelineSettings,
  WeekStartOption,
} from '../../utils/timelineUtils';

interface TimelineSettingsPopoverProps {
  settings: TimelineSettings;
  onChange: (next: TimelineSettings) => void;
  onClose: () => void;
}

export function TimelineSettingsPopover({
  settings,
  onChange,
  onClose,
}: TimelineSettingsPopoverProps) {
  return (
    <div
      role="dialog"
      aria-label="Timeline Settings"
      className="absolute right-0 top-10 z-50 w-72 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[5px_5px_0px_#000] p-3.5 space-y-3 text-xs font-display animate-in fade-in zoom-in-95 duration-150"
    >
      <div className="flex items-center justify-between pb-2 border-b-2 border-black/10 dark:border-white/10">
        <span className="text-[11px] font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6]">
          Timeline Settings
        </span>
        <button
          type="button"
          onClick={() => onChange({ ...DEFAULT_TIMELINE_SETTINGS })}
          className="text-[10px] font-black text-[#8B5CF6] dark:text-[#C084FC] hover:underline cursor-pointer"
        >
          Reset
        </button>
      </div>

      {/* Week Start Day */}
      <div>
        <label className="block text-[10px] font-black uppercase text-slate-500 dark:text-[#9CA3AF] mb-1">
          Week Starts On
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {(['Monday', 'Saturday', 'Sunday'] as WeekStartOption[]).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => onChange({ ...settings, weekStartDay: opt })}
              className={`py-1.5 px-2 rounded-lg border-2 text-[11px] font-black cursor-pointer transition-colors ${
                settings.weekStartDay === opt
                  ? 'bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11] border-black dark:border-white shadow-[1.5px_1.5px_0px_#000]'
                  : 'bg-[#FCF9F8] dark:bg-[#1E232E] text-slate-800 dark:text-[#D1D5DB] border-black dark:border-[#383F50]'
              }`}
            >
              {opt.slice(0, 3)}
            </button>
          ))}
        </div>
      </div>

      {/* Time Format */}
      <div>
        <label className="block text-[10px] font-black uppercase text-slate-500 dark:text-[#9CA3AF] mb-1">
          Time Format
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          {(['12h', '24h'] as TimeFormatOption[]).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => onChange({ ...settings, timeFormat: fmt })}
              className={`py-1.5 px-2 rounded-lg border-2 text-[11px] font-black uppercase cursor-pointer transition-colors ${
                settings.timeFormat === fmt
                  ? 'bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11] border-black dark:border-white shadow-[1.5px_1.5px_0px_#000]'
                  : 'bg-[#FCF9F8] dark:bg-[#1E232E] text-slate-800 dark:text-[#D1D5DB] border-black dark:border-[#383F50]'
              }`}
            >
              {fmt === '12h' ? '12-Hour (AM/PM)' : '24-Hour'}
            </button>
          ))}
        </div>
      </div>

      {/* Visible Hour Range */}
      <div>
        <label className="block text-[10px] font-black uppercase text-slate-500 dark:text-[#9CA3AF] mb-1">
          Visible Hours
        </label>
        <div className="grid grid-cols-2 gap-2">
          <select
            aria-label="Start hour"
            value={settings.startHour}
            onChange={(e) => {
              const nextStart = Number(e.target.value);
              onChange({
                ...settings,
                startHour: nextStart,
                endHour: Math.max(nextStart + 2, settings.endHour),
              });
            }}
            className="px-2 py-1.5 rounded-lg neo-input text-xs font-bold cursor-pointer"
          >
            {Array.from({ length: 22 }, (_, h) => (
              <option key={h} value={h}>
                From {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>

          <select
            aria-label="End hour"
            value={settings.endHour}
            onChange={(e) => {
              const nextEnd = Number(e.target.value);
              onChange({
                ...settings,
                endHour: nextEnd,
                startHour: Math.min(settings.startHour, nextEnd - 2),
              });
            }}
            className="px-2 py-1.5 rounded-lg neo-input text-xs font-bold cursor-pointer"
          >
            {Array.from({ length: 23 }, (_, idx) => {
              const h = idx + 2;
              return (
                <option key={h} value={h}>
                  To {String(h).padStart(2, '0')}:00
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {/* Show / Hide Weekends */}
      <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] cursor-pointer">
        <span className="text-xs font-black text-slate-800 dark:text-[#F3F4F6]">
          Show Weekends
        </span>
        <input
          type="checkbox"
          checked={settings.showWeekends}
          onChange={(e) => onChange({ ...settings, showWeekends: e.target.checked })}
          className="w-4 h-4 accent-[#8B5CF6] cursor-pointer"
        />
      </label>

      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1 bg-black dark:bg-[#383F50] text-white rounded-lg text-[11px] font-black cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  );
}
