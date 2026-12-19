import { useMemo } from 'react';
import { Project, Task } from '../../types';
import { getTodayInfo } from '../../utils/dateUtils';
import {
  buildTodaySummary,
  formatProjectBreadcrumb,
  isTaskDone,
} from '../../utils/workspaceUtils';

interface TodaySummaryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: Task[];
  projects: Project[];
  onTaskClick: (task: Task) => void;
  onToggleTaskDone: (task: Task) => void;
  onOpenProject: (projectId: string) => void;
}

export function TodaySummaryDrawer({
  isOpen,
  onClose,
  tasks,
  projects,
  onTaskClick,
  onToggleTaskDone,
  onOpenProject,
}: TodaySummaryDrawerProps) {
  const todayInfo = useMemo(() => getTodayInfo(), [isOpen]);
  const summary = useMemo(
    () => buildTodaySummary(tasks, projects, todayInfo.dateStr),
    [tasks, projects, todayInfo.dateStr]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/45 backdrop-blur-[1px] flex justify-end"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Today Summary"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md h-full bg-[#FCF9F8] dark:bg-[#0B0D11] border-l-2 border-black dark:border-[#383F50] shadow-[-6px_0px_0px_rgba(0,0,0,0.3)] flex flex-col font-display animate-in slide-in-from-right duration-200"
      >
        {/* Header */}
        <div className="px-4 py-3.5 bg-white dark:bg-[#161922] border-b-2 border-black dark:border-[#383F50] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6] flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-[#8B5CF6] dark:text-[#C084FC]">
                today
              </span>
              <span>Today Summary</span>
            </h2>
            <p className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF]">
              {todayInfo.dayName}, {todayInfo.dateStr}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Today Summary"
            className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px] leading-none">
              close
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scrollbar-custom p-4 space-y-5">
          {/* Quick Counts */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 bg-[#E9D5FF] dark:bg-[#2E1850] border-2 border-black dark:border-[#C084FC] rounded-xl text-center shadow-[2px_2px_0px_#000]">
              <div className="text-lg font-black text-slate-900 dark:text-[#F3F4F6]">
                {summary.todayTasks.length}
              </div>
              <div className="text-[9px] font-black uppercase text-slate-700 dark:text-[#E9D5FF]">
                Today
              </div>
            </div>
            <div className="p-2.5 bg-[#FECDD3] dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-xl text-center shadow-[2px_2px_0px_#000]">
              <div className="text-lg font-black text-rose-900 dark:text-[#FB7185]">
                {summary.overdueTasks.length}
              </div>
              <div className="text-[9px] font-black uppercase text-rose-900 dark:text-[#FECDD3]">
                Overdue
              </div>
            </div>
            <div className="p-2.5 bg-[#FEF08A] dark:bg-[#292312] border-2 border-black dark:border-[#FBBF24] rounded-xl text-center shadow-[2px_2px_0px_#000]">
              <div className="text-lg font-black text-slate-900 dark:text-[#FBBF24]">
                {summary.upcomingDeadlines7d.length}
              </div>
              <div className="text-[9px] font-black uppercase text-slate-700 dark:text-[#FEF08A]">
                7d Deadlines
              </div>
            </div>
          </div>

          {/* 1. Today's Scheduled Tasks */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-[#F3F4F6]">
              Today's Scheduled Tasks ({summary.todayTasks.length})
            </h3>
            {summary.todayTasks.length === 0 ? (
              <div className="p-3 bg-white dark:bg-[#161922] border-2 border-dashed border-slate-300 dark:border-[#383F50] rounded-xl text-xs font-medium text-slate-500 dark:text-[#9CA3AF]">
                No tasks scheduled for today yet.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.todayTasks.map((task) => {
                  const done = isTaskDone(task);
                  const crumb = task.projectId
                    ? formatProjectBreadcrumb(task.projectId, projects)
                    : '';
                  return (
                    <div
                      key={task.id}
                      className="p-2.5 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[2px_2px_0px_#000] flex items-center gap-2.5"
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => onToggleTaskDone(task)}
                        className="w-4 h-4 accent-[#8B5CF6] cursor-pointer shrink-0"
                        aria-label={`Mark ${task.title} done`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTaskClick(task);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div
                          className={`text-xs font-black truncate ${
                            done
                              ? 'line-through text-slate-400'
                              : 'text-slate-900 dark:text-[#F3F4F6]'
                          }`}
                        >
                          {task.title}
                        </div>
                        <div className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] truncate">
                          {task.time}
                          {crumb ? ` · ${crumb}` : ''}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Overdue Tasks */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-rose-700 dark:text-[#FB7185]">
              Overdue Tasks ({summary.overdueTasks.length})
            </h3>
            {summary.overdueTasks.length === 0 ? (
              <div className="p-3 bg-emerald-50 dark:bg-[#0A291E] border-2 border-black dark:border-[#10B981] rounded-xl text-xs font-bold text-emerald-900 dark:text-[#34D399]">
                All caught up — no overdue tasks!
              </div>
            ) : (
              <div className="space-y-2">
                {summary.overdueTasks.map((task) => {
                  const dueOrSched =
                    task.dueDate?.slice(0, 10) ||
                    task.scheduledStart?.slice(0, 10) ||
                    '';
                  return (
                    <div
                      key={task.id}
                      className="p-2.5 bg-rose-50 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] rounded-xl shadow-[2px_2px_0px_#000] flex items-center gap-2.5"
                    >
                      <input
                        type="checkbox"
                        checked={false}
                        onChange={() => onToggleTaskDone(task)}
                        className="w-4 h-4 accent-rose-600 cursor-pointer shrink-0"
                        aria-label={`Complete overdue task ${task.title}`}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTaskClick(task);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                          {task.title}
                        </div>
                        <div className="text-[10px] font-mono font-bold text-rose-700 dark:text-[#FB7185]">
                          Due/Past: {dueOrSched}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Deadlines in the Next 7 Days */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-800 dark:text-[#F3F4F6]">
              Deadlines (Next 7 Days) ({summary.upcomingDeadlines7d.length})
            </h3>
            {summary.upcomingDeadlines7d.length === 0 ? (
              <div className="p-3 bg-white dark:bg-[#161922] border-2 border-dashed border-slate-300 dark:border-[#383F50] rounded-xl text-xs font-medium text-slate-500 dark:text-[#9CA3AF]">
                No project deadlines in the next 7 days.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.upcomingDeadlines7d.map((item) => (
                  <button
                    key={item.project.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenProject(item.project.id);
                    }}
                    className="w-full text-left p-2.5 bg-[#FEF08A] dark:bg-[#292312] border-2 border-black dark:border-[#FBBF24] rounded-xl shadow-[2px_2px_0px_#000] flex items-center justify-between gap-2 cursor-pointer hover:brightness-95"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-rose-600 dark:text-[#FB7185] shrink-0">
                        flag
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                          {item.project.title}
                        </div>
                        <div className="text-[10px] font-bold text-slate-700 dark:text-[#D1D5DB] truncate">
                          {item.breadcrumb}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-[#0B0D11] border border-black dark:border-[#FBBF24] text-[10px] font-mono font-black text-slate-900 dark:text-[#FBBF24] shrink-0">
                      {item.daysRemaining === 0 ? 'Today' : `${item.daysRemaining}d`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
