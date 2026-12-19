import { useEffect, useMemo, useRef, useState } from 'react';
import { Project, Task } from '../../types';
import { COLOR_NAME_THEMES } from '../../utils/colorThemes';
import {
  formatProjectBreadcrumb,
  isTaskDone,
  searchWorkspace,
} from '../../utils/workspaceUtils';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: Task[];
  projects: Project[];
  onSelectTask: (task: Task) => void;
  onSelectProject: (projectId: string) => void;
}

export function GlobalSearchModal({
  isOpen,
  onClose,
  tasks,
  projects,
  onSelectTask,
  onSelectProject,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const results = useMemo(
    () => searchWorkspace(query, tasks, projects),
    [query, tasks, projects]
  );

  const totalCount =
    results.tasks.length + results.projects.length + results.notes.length;

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[2px] flex items-start justify-center p-4 pt-16 sm:pt-24 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Search"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[6px_6px_0px_#000] overflow-hidden font-display flex flex-col max-h-[75vh]"
      >
        {/* Search Input Header */}
        <div className="p-3.5 border-b-2 border-black dark:border-[#383F50] flex items-center gap-2.5 bg-[#FCF9F8] dark:bg-[#1E232E]">
          <span className="material-symbols-outlined text-[20px] text-[#8B5CF6] dark:text-[#C084FC]">
            search
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks, projects, and notes..."
            className="flex-1 bg-transparent outline-none text-sm font-bold text-slate-900 dark:text-[#F3F4F6] placeholder:text-slate-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[10px] font-black uppercase px-2 py-0.5 rounded border border-black/30 dark:border-[#383F50] text-slate-600 dark:text-[#9CA3AF] hover:bg-slate-200 dark:hover:bg-[#161922] cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="w-7 h-7 rounded-md border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] flex items-center justify-center cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px] leading-none">
              close
            </span>
          </button>
        </div>

        {/* Results Body */}
        <div className="p-4 overflow-y-auto scrollbar-custom space-y-5 flex-1">
          {!query.trim() ? (
            <div className="py-10 text-center space-y-2">
              <span className="material-symbols-outlined text-[32px] text-slate-300 dark:text-[#383F50]">
                manage_search
              </span>
              <p className="text-xs font-bold text-slate-500 dark:text-[#9CA3AF]">
                Type to search across {tasks.length} tasks, {projects.length}{' '}
                projects, and project notes.
              </p>
              <p className="text-[10px] font-mono text-slate-400">
                Tip: Press Ctrl+K / Cmd+K anytime
              </p>
            </div>
          ) : totalCount === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <p className="text-sm font-black text-slate-800 dark:text-[#F3F4F6]">
                No matches for "{query.trim()}"
              </p>
              <p className="text-xs font-medium text-slate-500 dark:text-[#9CA3AF]">
                Try another keyword from a task title, project goal, or note.
              </p>
            </div>
          ) : (
            <>
              {/* Projects Section */}
              {results.projects.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                    Projects ({results.projects.length})
                  </div>
                  <div className="space-y-1.5">
                    {results.projects.map((p) => {
                      const theme = COLOR_NAME_THEMES[p.color] || COLOR_NAME_THEMES.Lavender;
                      const crumb = formatProjectBreadcrumb(p.id, projects);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectProject(p.id);
                          }}
                          className="w-full text-left p-2.5 bg-[#FCF9F8] dark:bg-[#1E232E] hover:bg-white dark:hover:bg-[#2A3346] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[2px_2px_0px_#000] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-7 h-7 rounded-md border-2 border-black flex items-center justify-center shrink-0 ${theme.cardClasses}`}
                            >
                              <span className="material-symbols-outlined text-[15px] leading-none text-slate-900 dark:text-[#F3F4F6]">
                                folder_special
                              </span>
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                                {p.title}
                              </div>
                              <div className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] truncate">
                                {crumb}
                              </div>
                            </div>
                          </div>
                          {p.deadline && (
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-[#161922] border border-black/30 dark:border-[#383F50] text-slate-700 dark:text-[#D1D5DB] shrink-0">
                              {p.deadline}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tasks Section */}
              {results.tasks.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                    Tasks ({results.tasks.length})
                  </div>
                  <div className="space-y-1.5">
                    {results.tasks.map((t) => {
                      const done = isTaskDone(t);
                      const crumb = t.projectId
                        ? formatProjectBreadcrumb(t.projectId, projects)
                        : '';
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectTask(t);
                          }}
                          className="w-full text-left p-2.5 bg-white dark:bg-[#161922] hover:bg-slate-50 dark:hover:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[2px_2px_0px_#000] flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="material-symbols-outlined text-[16px] text-[#8B5CF6] dark:text-[#C084FC] shrink-0">
                              {done ? 'check_circle' : 'task_alt'}
                            </span>
                            <div className="min-w-0">
                              <div
                                className={`text-xs font-black truncate ${
                                  done
                                    ? 'line-through text-slate-400'
                                    : 'text-slate-900 dark:text-[#F3F4F6]'
                                }`}
                              >
                                {t.title}
                              </div>
                              <div className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] truncate">
                                {crumb || t.subtitle || t.category}
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono font-bold text-slate-600 dark:text-[#9CA3AF] shrink-0">
                            {t.scheduledStart ? `${t.scheduledStart.slice(0, 10)} · ${t.time}` : 'Unscheduled'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Project Notes Section */}
              {results.notes.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-[#9CA3AF]">
                    Notes ({results.notes.length})
                  </div>
                  <div className="space-y-1.5">
                    {results.notes.map((hit) => (
                      <button
                        key={`${hit.projectId}-${hit.note.id}`}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectProject(hit.projectId);
                        }}
                        className="w-full text-left p-2.5 bg-amber-50 dark:bg-[#292312] hover:brightness-95 border-2 border-black dark:border-[#FBBF24] rounded-xl shadow-[2px_2px_0px_#000] space-y-1 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] font-black text-slate-700 dark:text-[#FBBF24]">
                          <span className="truncate">{hit.breadcrumb}</span>
                          <span className="font-mono shrink-0">
                            {hit.note.createdAt ? hit.note.createdAt.slice(0, 10) : ''}
                          </span>
                        </div>
                        <p className="text-xs font-medium font-sans text-slate-900 dark:text-[#F3F4F6] line-clamp-2 whitespace-pre-wrap">
                          {hit.note.text}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
