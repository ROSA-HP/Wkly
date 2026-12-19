import { useState, useMemo, useRef, useEffect } from 'react';
import {
  Category,
  CategoryKind,
  DayOfWeek,
  ModalState,
  Project,
  Task,
} from '../../types';
import { DayColumn } from '../dashboard/DayColumn';
import {
  DayInfo,
  getWeekDays,
  extractTaskYmd,
  getWeekNumber,
  computeWeekScheduleStats,
} from '../../utils/dateUtils';
import {
  COLOR_NAME_THEMES,
  getCategoryMaterialIcon,
} from '../../utils/colorThemes';
import { getDeadlinesForYmd } from '../../utils/projectUtils';
import { resolveCategoryForTask } from '../../utils/timelineUtils';
import { FabMenu } from '../dashboard/FabMenu';
import { MobileDashboardView } from './MobileDashboardView';
import { MobileTimelineView } from './MobileTimelineView';
import { WklyLogo } from '../layout/WklyLogo';
import {
  CreateCategoryPayload,
  QuickAddTaskPayload,
  TasksPanel,
} from '../tasks/TasksPanel';
import { TimelineView } from '../timeline/TimelineView';
import { CreateProjectPayload } from '../projects/NewProjectModal';
import { ProjectsView } from '../projects/ProjectsView';

export type DashboardViewMode = 'cards' | 'timeline';
export type WorkspaceTab = 'calendar' | 'projects';

interface DashboardViewProps {
  tasks: Task[];
  categories: Category[];
  projects: Project[];
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
  onProjectClick: (projectId: string) => void;
  onCreateProject: (payload: CreateProjectPayload) => Promise<Project | null>;
  onUpdateProject: (projectId: string, patch: Partial<Project>) => Promise<Project | null>;
  onDeleteProject: (projectId: string, mode: 'deleteTasks' | 'unassignTasks') => Promise<void>;
  onReorderProjects: (
    items: Array<{ id: string; parentId?: string | null; order: number }>
  ) => Promise<void>;
  onAddProjectNote: (projectId: string, text: string) => Promise<void>;
  onUpdateProjectNote: (projectId: string, noteId: string, text: string) => Promise<void>;
  onDeleteProjectNote: (projectId: string, noteId: string) => Promise<void>;
  onOpenStructuredTaskModal: (project: Project, categoryKind: CategoryKind) => void;
  viewMode: DashboardViewMode;
  onChangeViewMode: (mode: DashboardViewMode) => void;
  onOpenModal: (modal: ModalState) => void;
  onTaskClick: (task: Task) => void;
  onAddTaskDay?: (day: DayOfWeek, dateStr: string) => void;
  onOpenFullBuilderAtSlot?: (day: DayOfWeek, dateStr: string, timeStr: string) => void;
  onUpdateTask: (
    taskId: string,
    updatedFields: Partial<Task>,
    historyLabel?: string
  ) => Promise<void>;
  onQuickCreateScheduledTask: (payload: Omit<Task, 'id'>) => Promise<Task | null>;
  onScheduleOrMoveTask: (
    taskId: string,
    patch: Partial<Task>,
    historyLabel: string
  ) => Promise<void> | void;
  onQuickAddUnscheduledTask: (payload: QuickAddTaskPayload) => Promise<void> | void;
  onCreateCategory: (payload: CreateCategoryPayload) => Promise<Category | null>;
  onOpenSearch?: () => void;
  onOpenTodaySummary?: () => void;
  onOpenCategoryManager?: () => void;
  todayAlertCount?: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  isLoading?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onLogout?: () => void;
}

function parseTimeToMinutes(timeStr?: string, isoDate?: string): number {
  if (timeStr) {
    const match = timeStr.trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const minutes = parseInt(match[2], 10) || 0;
      const period = match[3] ? match[3].toUpperCase() : null;

      if (period === 'PM' && hours < 12) {
        hours += 12;
      } else if (period === 'AM' && hours === 12) {
        hours = 0;
      }
      return hours * 60 + minutes;
    }
  }

  if (isoDate) {
    const parsed = new Date(isoDate);
    if (!isNaN(parsed.getTime())) {
      return parsed.getUTCHours() * 60 + parsed.getUTCMinutes();
    }
  }

  return 9999;
}

export function DashboardView({
  tasks,
  categories,
  projects,
  activeTab,
  onChangeTab,
  selectedProjectId,
  onSelectProjectId,
  onProjectClick,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onReorderProjects,
  onAddProjectNote,
  onUpdateProjectNote,
  onDeleteProjectNote,
  onOpenStructuredTaskModal,
  viewMode,
  onChangeViewMode,
  onOpenModal,
  onTaskClick,
  onAddTaskDay,
  onOpenFullBuilderAtSlot,
  onUpdateTask,
  onQuickCreateScheduledTask,
  onScheduleOrMoveTask,
  onQuickAddUnscheduledTask,
  onCreateCategory,
  onOpenSearch,
  onOpenTodaySummary,
  onOpenCategoryManager,
  todayAlertCount = 0,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  isLoading = false,
  isDarkMode,
  onToggleDarkMode,
  onLogout,
}: DashboardViewProps) {
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('ALL');
  const [selectedProjectFilter, setSelectedProjectFilter] = useState<string>('ALL');
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isCardsTasksDrawerOpen, setIsCardsTasksDrawerOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isProfileOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsProfileOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isProfileOpen]);

  const weekDays = useMemo(() => getWeekDays(weekOffset), [weekOffset]);
  const startDay = weekDays[0];
  const endDay = weekDays[6];
  const weekRangeLabel = `${startDay.monthShort} ${String(startDay.date).padStart(2, '0')} – ${endDay.monthShort} ${String(endDay.date).padStart(2, '0')}, ${startDay.dateStr.slice(0, 4)}`;

  const currentWeekNumber = useMemo(() => {
    return getWeekNumber(startDay.dateStr);
  }, [startDay]);

  const currentWeekDateStrs = useMemo(
    () => new Set(weekDays.map((d) => d.dateStr)),
    [weekDays]
  );

  // Active scheduled tasks for the week in view (excluding unscheduled tasks where scheduledStart === null)
  const activeWeekTasks = useMemo(() => {
    return tasks.filter((task) => {
      if (task.scheduledStart === null) {
        return false;
      }
      if (task.scheduledStart) {
        const ymd = task.scheduledStart.slice(0, 10);
        return currentWeekDateStrs.has(ymd);
      }
      const taskYmd = extractTaskYmd(task);
      if (taskYmd) {
        return currentWeekDateStrs.has(taskYmd);
      }
      return weekOffset === 0;
    });
  }, [tasks, currentWeekDateStrs, weekOffset]);

  // Apply project filter first so category chip counts stay coherent with project selection if selected
  const projectScopedWeekTasks = useMemo(() => {
    if (selectedProjectFilter === 'ALL') return activeWeekTasks;
    if (selectedProjectFilter === 'NONE') {
      return activeWeekTasks.filter((t) => !t.projectId);
    }
    return activeWeekTasks.filter((t) => t.projectId === selectedProjectFilter);
  }, [activeWeekTasks, selectedProjectFilter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of categories) {
      counts[cat.id] = 0;
    }
    for (const task of projectScopedWeekTasks) {
      const resolved = resolveCategoryForTask(task, categories);
      if (resolved) {
        counts[resolved.id] = (counts[resolved.id] || 0) + 1;
      }
    }
    return counts;
  }, [projectScopedWeekTasks, categories]);

  const filteredTasks = useMemo(() => {
    if (selectedCategoryFilter === 'ALL') {
      return projectScopedWeekTasks;
    }
    return projectScopedWeekTasks.filter((t) => {
      const resolved = resolveCategoryForTask(t, categories);
      if (resolved) return resolved.id === selectedCategoryFilter;
      return t.categoryId === selectedCategoryFilter;
    });
  }, [projectScopedWeekTasks, selectedCategoryFilter, categories]);

  // Also keep full-dataset filtered scheduled tasks for TimelineView (which may use custom week start/range)
  const allFilteredScheduledTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (t.scheduledStart === null) return false;
      if (selectedProjectFilter !== 'ALL') {
        if (selectedProjectFilter === 'NONE' && t.projectId) return false;
        if (selectedProjectFilter !== 'NONE' && t.projectId !== selectedProjectFilter) return false;
      }
      if (selectedCategoryFilter !== 'ALL') {
        const resolved = resolveCategoryForTask(t, categories);
        if (resolved ? resolved.id !== selectedCategoryFilter : t.categoryId !== selectedCategoryFilter) {
          return false;
        }
      }
      return true;
    });
  }, [tasks, selectedProjectFilter, selectedCategoryFilter, categories]);

  const getTasksForDay = (dayObj: DayInfo) =>
    filteredTasks
      .filter((task) => {
        if (task.scheduledStart) {
          return task.scheduledStart.slice(0, 10) === dayObj.dateStr;
        }
        const taskYmd = extractTaskYmd(task);
        if (taskYmd) {
          return taskYmd === dayObj.dateStr;
        }
        return weekOffset === 0 && task.day === dayObj.name;
      })
      .slice()
      .sort((a, b) => parseTimeToMinutes(a.time, a.date) - parseTimeToMinutes(b.time, b.date));

  const weekScheduleStats = useMemo(() => {
    return computeWeekScheduleStats(filteredTasks, startDay.dateStr, endDay.dateStr);
  }, [filteredTasks, startDay.dateStr, endDay.dateStr]);

  const unscheduledCount = useMemo(
    () => tasks.filter((t) => t.scheduledStart === null).length,
    [tasks]
  );

  const activeRootProjectsCount = useMemo(
    () => projects.filter((p) => !p.parentId && p.status !== 'archived').length,
    [projects]
  );

  // Mobile category bridge for preserved MobileDashboardView
  const mobileLegacyCategory = useMemo(() => {
    if (selectedCategoryFilter === 'ALL') return 'ALL' as const;
    const cat = categories.find((c) => c.id === selectedCategoryFilter);
    if (!cat) return 'ALL' as const;
    if (cat.kind === 'training') return 'TRAINING' as const;
    if (cat.kind === 'studying') return 'STUDYING' as const;
    return 'OTHER' as const;
  }, [selectedCategoryFilter, categories]);

  const handleMobileSelectCategory = (cat: 'ALL' | 'TRAINING' | 'STUDYING' | 'OTHER' | 'RECOVERY') => {
    if (cat === 'ALL') {
      setSelectedCategoryFilter('ALL');
      return;
    }
    const kind = cat === 'TRAINING' || cat === 'RECOVERY' ? 'training' : cat === 'STUDYING' ? 'studying' : 'other';
    const matched = categories.find((c) => c.kind === kind);
    setSelectedCategoryFilter(matched ? matched.id : 'ALL');
  };

  const handleQuickAddTask = () => {
    const today = weekDays.find((d) => d.isToday) || weekDays[0];
    if (onAddTaskDay && today) {
      onAddTaskDay(today.name, today.dateStr);
    } else {
      onOpenModal('task-chooser');
    }
  };

  const getChipClasses = (cat: Category, isSelected: boolean) => {
    if (!isSelected) {
      return 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-50 dark:hover:bg-[#1E232E]';
    }
    const theme = COLOR_NAME_THEMES[cat.color] || COLOR_NAME_THEMES.Yellow;
    return `${theme.cardClasses} text-slate-900 dark:text-[#F3F4F6] font-black`;
  };

  return (
    <section className="flex-1 flex flex-col relative min-h-screen bg-[#FCF9F8] dark:bg-[#0B0D11] transition-colors duration-200 animate-in fade-in">
      {/* Mobile & Tablet Layout (Visible on screens <= 1024px via @media CSS) */}
      <div className="wkly-mobile-tablet-only w-full">
        {activeTab === 'projects' ? (
          <div className="min-h-screen flex flex-col bg-[#FCF9F8] dark:bg-[#0B0D11]">
            <header className="sticky top-0 z-40 bg-white dark:bg-[#161922] border-b-2 border-black dark:border-[#383F50] px-3 py-2 flex items-center justify-between gap-2 font-display">
              <div className="flex items-center gap-2">
                <WklyLogo id="mobile-proj-wkly-logo" size="sm" />
                <div
                  role="tablist"
                  aria-label="Mobile Workspace Navigation"
                  className="flex items-center bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg overflow-hidden text-[11px] font-black shadow-[1.5px_1.5px_0px_#000]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={false}
                    onClick={() => onChangeTab('calendar')}
                    className="px-2.5 py-1 text-slate-700 dark:text-[#D1D5DB] border-r-2 border-black dark:border-[#383F50] cursor-pointer"
                  >
                    Calendar
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    onClick={() => onChangeTab('projects')}
                    className="px-2.5 py-1 bg-[#8B5CF6] text-white cursor-pointer"
                  >
                    Projects ({activeRootProjectsCount})
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {onOpenSearch && (
                  <button
                    type="button"
                    onClick={onOpenSearch}
                    title="Search"
                    aria-label="Open Global Search"
                    className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">
                      search
                    </span>
                  </button>
                )}
                {onOpenTodaySummary && (
                  <button
                    type="button"
                    onClick={onOpenTodaySummary}
                    title="Today Summary"
                    aria-label="Open Today Summary"
                    className="relative w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">
                      today
                    </span>
                    {todayAlertCount > 0 && (
                      <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black border border-black flex items-center justify-center">
                        {todayAlertCount > 9 ? '9+' : todayAlertCount}
                      </span>
                    )}
                  </button>
                )}
                {onToggleDarkMode && (
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Night Mode'}
                    className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] flex items-center justify-center shadow-[1.5px_1.5px_0px_#000] cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] leading-none">
                      {isDarkMode ? 'light_mode' : 'dark_mode'}
                    </span>
                  </button>
                )}
              </div>
            </header>
            <ProjectsView
              projects={projects}
              tasks={tasks}
              categories={categories}
              selectedProjectId={selectedProjectId}
              onSelectProjectId={onSelectProjectId}
              onCreateProject={onCreateProject}
              onUpdateProject={onUpdateProject}
              onDeleteProject={onDeleteProject}
              onReorderProjects={onReorderProjects}
              onAddNote={onAddProjectNote}
              onUpdateNote={onUpdateProjectNote}
              onDeleteNote={onDeleteProjectNote}
              onCreateTask={onQuickCreateScheduledTask}
              onUpdateTask={onUpdateTask}
              onTaskClick={onTaskClick}
              onOpenStructuredTaskModal={onOpenStructuredTaskModal}
            />
          </div>
        ) : viewMode === 'timeline' ? (
          <MobileTimelineView
            tasks={tasks}
            scheduledTasks={allFilteredScheduledTasks}
            categories={categories}
            projects={projects}
            weekOffset={weekOffset}
            onSetWeekOffset={setWeekOffset}
            onResetWeekOffset={() => setWeekOffset(0)}
            onSwitchToCards={() => onChangeViewMode('cards')}
            onTaskClick={onTaskClick}
            onQuickCreateScheduledTask={async (payload) => {
              await onQuickCreateScheduledTask(payload);
            }}
            onScheduleOrMoveTask={onScheduleOrMoveTask}
            onQuickAddUnscheduledTask={onQuickAddUnscheduledTask}
            onCreateCategory={onCreateCategory}
            onOpenProjects={() => onChangeTab('projects')}
            onProjectClick={onProjectClick}
            isDarkMode={isDarkMode}
            onToggleDarkMode={onToggleDarkMode}
          />
        ) : (
          <MobileDashboardView
            tasks={tasks}
            projects={projects}
            weekDays={weekDays}
            weekOffset={weekOffset}
            onSetWeekOffset={setWeekOffset}
            onResetWeekOffset={() => setWeekOffset(0)}
            selectedCategory={mobileLegacyCategory}
            onSelectCategory={handleMobileSelectCategory}
            onTaskClick={onTaskClick}
            onAddTaskDay={onAddTaskDay}
            onUpdateTask={onUpdateTask}
            isDarkMode={isDarkMode}
            onToggleDarkMode={onToggleDarkMode}
            onSwitchToTimeline={() => onChangeViewMode('timeline')}
            onOpenProjects={() => onChangeTab('projects')}
            onProjectClick={onProjectClick}
            onOpenTasksDrawer={() => setIsCardsTasksDrawerOpen(true)}
            unscheduledCount={unscheduledCount}
          />
        )}
      </div>

      {/* Desktop Layout (Visible on screens > 1024px via @media CSS) */}
      <div className="wkly-desktop-only w-full flex-col flex-1">
        {/* Top Unified Navbar (Sticky, shared across Calendar & Projects) */}
        <header className="sticky top-0 z-40 bg-white dark:bg-[#161922] border-b-2 border-black dark:border-[#383F50] px-4 py-2 flex items-center justify-between gap-2 font-display transition-colors shadow-xs">
          {/* Left: Brand Identity + Primary Workspace Navigation */}
          <div className="flex items-center gap-2.5 shrink-0">
            <WklyLogo id="desktop-wkly-logo" size="sm" />
            <div className="h-6 w-[2px] bg-black/15 dark:bg-white/20 hidden xl:block"></div>
            <div className="hidden xl:block">
              <div className="flex items-center gap-1.5">
                <h1 className="text-[13px] font-black uppercase tracking-tight text-slate-900 dark:text-[#F3F4F6] leading-none">
                  Rosa's Wkly Plan
                </h1>
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="Live Synced"></span>
              </div>
              <p className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] leading-none mt-0.5">
                Stanford Track & Field · D1
              </p>
            </div>

            {/* Top-Level Workspace Tabs: Calendar | Projects */}
            <div
              role="tablist"
              aria-label="Workspace Navigation"
              className="flex items-center bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] overflow-hidden text-[11px] font-black"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'calendar'}
                onClick={() => onChangeTab('calendar')}
                className={`px-2.5 py-1.5 flex items-center gap-1 cursor-pointer transition-colors border-r-2 border-black dark:border-[#383F50] ${
                  activeTab === 'calendar'
                    ? 'bg-black text-white dark:bg-white dark:text-[#0B0D11]'
                    : 'text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#2A3346]'
                }`}
              >
                <span className="material-symbols-outlined text-[14px] leading-none">
                  calendar_month
                </span>
                <span>Calendar</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'projects'}
                onClick={() => onChangeTab('projects')}
                className={`px-2.5 py-1.5 flex items-center gap-1 cursor-pointer transition-colors ${
                  activeTab === 'projects'
                    ? 'bg-black text-white dark:bg-white dark:text-[#0B0D11]'
                    : 'text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#2A3346]'
                }`}
              >
                <span className="material-symbols-outlined text-[14px] leading-none">
                  folder_special
                </span>
                <span>Projects</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[9px] font-mono ${
                    activeTab === 'projects'
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-black/10 dark:bg-white/10 text-slate-800 dark:text-[#F3F4F6]'
                  }`}
                >
                  {activeRootProjectsCount}
                </span>
              </button>
            </div>
          </div>

          {/* Center: Week Navigation Control Bar + View Switcher (Calendar Tab) */}
          {activeTab === 'calendar' ? (
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] dark:shadow-[2px_2px_0px_#000000] overflow-hidden text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setWeekOffset((prev) => prev - 1)}
                  title="Previous Week"
                  className="px-2 py-1.5 hover:bg-slate-200 dark:hover:bg-[#2A3346] text-slate-900 dark:text-[#F3F4F6] border-r-2 border-black dark:border-[#383F50] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px] leading-none">chevron_left</span>
                </button>

                <div className="px-2.5 py-1 flex items-center gap-1.5 select-none">
                  <span className="material-symbols-outlined text-[14px] text-slate-400 dark:text-[#9CA3AF] leading-none">
                    calendar_month
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-[#F3F4F6] tracking-tight whitespace-nowrap">
                    {weekRangeLabel}
                  </span>
                  <span className="px-1.5 py-0.5 bg-black dark:bg-[#383F50] text-white text-[9px] font-black rounded uppercase">
                    W{currentWeekNumber}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setWeekOffset((prev) => prev + 1)}
                  title="Next Week"
                  className="px-2 py-1.5 hover:bg-slate-200 dark:hover:bg-[#2A3346] text-slate-900 dark:text-[#F3F4F6] border-l-2 border-black dark:border-[#383F50] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <span className="material-symbols-outlined text-[15px] leading-none">chevron_right</span>
                </button>
              </div>

              {weekOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => setWeekOffset(0)}
                  title="Reset to current week"
                  className="px-2 py-1.5 text-[10px] font-black uppercase bg-[#8B5CF6] hover:bg-[#7c3aed] text-white rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] cursor-pointer flex items-center gap-1 transition-transform active:translate-x-0.5 active:translate-y-0.5"
                >
                  <span className="material-symbols-outlined text-[13px] leading-none">restart_alt</span>
                  <span className="hidden 2xl:inline">Current Week</span>
                </button>
              )}

              {/* Cards | Timeline View Switcher */}
              <div
                role="group"
                aria-label="Schedule View Switcher"
                className="flex items-center bg-[#FCF9F8] dark:bg-[#1E232E] border-2 border-black dark:border-[#383F50] rounded-lg shadow-[2px_2px_0px_#000] overflow-hidden text-[11px] font-black"
              >
                <button
                  type="button"
                  onClick={() => onChangeViewMode('cards')}
                  aria-pressed={viewMode === 'cards'}
                  className={`px-2 py-1.5 flex items-center gap-1 cursor-pointer transition-colors border-r-2 border-black dark:border-[#383F50] ${
                    viewMode === 'cards'
                      ? 'bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11]'
                      : 'text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#2A3346]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px] leading-none">
                    view_week
                  </span>
                  <span>Cards</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeViewMode('timeline')}
                  aria-pressed={viewMode === 'timeline'}
                  className={`px-2 py-1.5 flex items-center gap-1 cursor-pointer transition-colors ${
                    viewMode === 'timeline'
                      ? 'bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11]'
                      : 'text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-200 dark:hover:bg-[#2A3346]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[14px] leading-none">
                    view_timeline
                  </span>
                  <span>Timeline</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="hidden lg:flex items-center gap-2 text-xs font-black text-slate-600 dark:text-[#9CA3AF]">
              <span className="material-symbols-outlined text-[16px] text-[#8B5CF6]">flag</span>
              <span>Goals, Milestones & Project Schedules</span>
            </div>
          )}

          {/* Right: Status Badges, Add Task, Night Mode Toggle, and User Profile */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* CNS Readiness */}
            <div className="hidden xl:flex items-center gap-1 px-2 py-1 bg-[#A7F3D0] dark:bg-[#0A291E] text-emerald-950 dark:text-[#10B981] border-2 border-black dark:border-[#10B981] rounded-lg font-black text-[10px] shadow-[2px_2px_0px_#000] cursor-default whitespace-nowrap">
              <span className="material-symbols-outlined text-[14px] leading-none text-emerald-800 dark:text-[#10B981] animate-pulse">
                bolt
              </span>
              <span>CNS 94%</span>
            </div>

            {/* Streak Badge */}
            <div className="hidden lg:flex items-center gap-1 px-2 py-1 bg-orange-100 dark:bg-[#2E190B] text-orange-950 dark:text-[#F97316] border-2 border-black dark:border-[#F97316] rounded-lg font-black text-[10px] shadow-[2px_2px_0px_#000] cursor-default whitespace-nowrap">
              <span className="material-symbols-outlined text-[14px] leading-none text-orange-600 dark:text-[#F97316]">
                local_fire_department
              </span>
              <span>12 DAYS</span>
            </div>

            {/* Quick Add Task Button */}
            <button
              type="button"
              onClick={handleQuickAddTask}
              className="px-2.5 py-1.5 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-[11px] font-black uppercase tracking-wider rounded-lg border-2 border-black shadow-[2px_2px_0px_#000] flex items-center gap-1 cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5 whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[15px] leading-none text-yellow-300">add</span>
              <span>Add Task</span>
            </button>

            {/* Global Search (Ctrl+K) */}
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                title="Search tasks, projects & notes (Ctrl+K)"
                aria-label="Open Global Search"
                className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5 shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] leading-none">
                  search
                </span>
              </button>
            )}

            {/* Today Summary */}
            {onOpenTodaySummary && (
              <button
                type="button"
                onClick={onOpenTodaySummary}
                title="Today Summary (scheduled, overdue & 7-day deadlines)"
                aria-label="Open Today Summary"
                className="relative w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5 shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] leading-none">
                  today
                </span>
                {todayAlertCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black border border-black flex items-center justify-center leading-none">
                    {todayAlertCount > 9 ? '9+' : todayAlertCount}
                  </span>
                )}
              </button>
            )}

            {/* Dark / Light Mode Toggle */}
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Night Mode'}
                className="w-8 h-8 rounded-lg border-2 border-black dark:border-[#383F50] bg-white dark:bg-[#1E232E] text-slate-900 dark:text-[#F3F4F6] hover:bg-slate-100 dark:hover:bg-[#2A3346] flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer transition-transform active:translate-x-0.5 active:translate-y-0.5 shrink-0"
              >
                <span className="material-symbols-outlined text-[16px] leading-none">
                  {isDarkMode ? 'light_mode' : 'dark_mode'}
                </span>
              </button>
            )}

            {/* Profile Dropdown Menu */}
            <div className="relative shrink-0" ref={profileRef}>
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                className="w-8 h-8 rounded-full bg-[#FFE4E6] dark:bg-[#2A161D] text-slate-900 dark:text-[#FB7185] border-2 border-black dark:border-[#FB7185] font-black text-xs flex items-center justify-center shadow-[2px_2px_0px_#000] cursor-pointer hover:rotate-6 transition-all"
                aria-label="User Profile Menu"
              >
                RP
              </button>

              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-xl shadow-[4px_4px_0px_#000] dark:shadow-[4px_4px_0px_#000000] p-3 z-50 text-xs font-display animate-in fade-in zoom-in-95 duration-150">
                  <div className="flex items-center gap-2.5 pb-2.5 border-b border-black/10 dark:border-white/10">
                    <div className="w-9 h-9 rounded-full bg-[#FFE4E6] dark:bg-[#2A161D] text-slate-900 dark:text-[#FB7185] border-2 border-black dark:border-[#FB7185] font-black text-xs flex items-center justify-center shadow-[1.5px_1.5px_0px_#000]">
                      RP
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                        Rosa Athlete
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-[#9CA3AF] truncate">
                        rosa.athlete@stanford.edu
                      </div>
                    </div>
                  </div>

                  <div className="py-2 space-y-1 text-[11px] font-bold text-slate-700 dark:text-[#D1D5DB]">
                    <div className="px-2 py-1 bg-slate-50 dark:bg-[#1E232E] rounded border border-black/10 dark:border-white/10 flex items-center justify-between">
                      <span className="text-slate-500 dark:text-[#9CA3AF]">Team:</span>
                      <span className="font-extrabold text-slate-900 dark:text-[#F3F4F6]">Stanford T&F (D1)</span>
                    </div>
                    <div className="px-2 py-1 bg-slate-50 dark:bg-[#1E232E] rounded border border-black/10 dark:border-white/10 flex items-center justify-between">
                      <span className="text-slate-500 dark:text-[#9CA3AF]">This Week:</span>
                      <span className="font-extrabold text-slate-900 dark:text-[#F3F4F6]">{activeWeekTasks.length} Blocks</span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setWeekOffset(0);
                        setIsProfileOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-slate-100 dark:hover:bg-[#1E232E] text-slate-800 dark:text-[#E5E7EB] font-bold flex items-center gap-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[15px]">today</span>
                      <span>Jump to Today</span>
                    </button>
                    {onLogout && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          onLogout();
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded hover:bg-rose-50 dark:hover:bg-[#2A161D] text-rose-600 dark:text-[#FB7185] font-black flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        <span className="material-symbols-outlined text-[15px]">logout</span>
                        <span>Sign Out / Switch</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {activeTab === 'projects' ? (
          <ProjectsView
            projects={projects}
            tasks={tasks}
            categories={categories}
            selectedProjectId={selectedProjectId}
            onSelectProjectId={onSelectProjectId}
            onCreateProject={onCreateProject}
            onUpdateProject={onUpdateProject}
            onDeleteProject={onDeleteProject}
            onReorderProjects={onReorderProjects}
            onAddNote={onAddProjectNote}
            onUpdateNote={onUpdateProjectNote}
            onDeleteNote={onDeleteProjectNote}
            onCreateTask={onQuickCreateScheduledTask}
            onUpdateTask={onUpdateTask}
            onTaskClick={onTaskClick}
            onOpenStructuredTaskModal={onOpenStructuredTaskModal}
          />
        ) : (
          <>
            {/* Subheader Filter Controls (Shared by Cards and Timeline) */}
            <div className="bg-[#F6F3F2] dark:bg-[#1E232E] border-b-2 border-black dark:border-[#383F50] px-5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs font-bold font-display transition-colors">
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-custom pb-0.5">
                <span className="text-slate-500 dark:text-[#9CA3AF] uppercase tracking-wider text-[10px] font-black mr-1">
                  Filter:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCategoryFilter('ALL')}
                  className={`px-3 py-1 border-2 rounded shadow-[1.5px_1.5px_0px_#000] whitespace-nowrap transition-all cursor-pointer ${
                    selectedCategoryFilter === 'ALL'
                      ? 'bg-[#8B5CF6] dark:bg-[#A855F7] text-white dark:text-[#0B0D11] border-black dark:border-white font-black'
                      : 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-50 dark:hover:bg-[#2E1850]'
                  }`}
                >
                  ALL CATEGORIES ({projectScopedWeekTasks.length})
                </button>

                {categories.map((cat) => {
                  const isSelected = selectedCategoryFilter === cat.id;
                  const count = categoryCounts[cat.id] || 0;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryFilter(cat.id)}
                      className={`px-3 py-1 border-2 rounded shadow-[1.5px_1.5px_0px_#000] whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 uppercase ${getChipClasses(
                        cat,
                        isSelected
                      )}`}
                    >
                      <span className="material-symbols-outlined text-[15px] leading-none">
                        {getCategoryMaterialIcon(cat)}
                      </span>
                      <span>
                        {cat.name} ({count})
                      </span>
                    </button>
                  );
                })}

                {onOpenCategoryManager && (
                  <button
                    type="button"
                    onClick={onOpenCategoryManager}
                    title="Manage Categories (rename, recolor, delete)"
                    aria-label="Manage Categories"
                    className="px-2 py-1 border-2 border-black dark:border-[#383F50] rounded bg-white dark:bg-[#161922] text-slate-700 dark:text-[#D1D5DB] hover:bg-slate-100 dark:hover:bg-[#2A3346] shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span className="material-symbols-outlined text-[15px] leading-none">
                      tune
                    </span>
                  </button>
                )}

                {/* Optional Project Filter */}
                {projects.length > 0 && (
                  <div className="flex items-center gap-1 ml-1 pl-2 border-l-2 border-black/15 dark:border-white/15 shrink-0">
                    <span className="material-symbols-outlined text-[15px] text-slate-500 dark:text-[#9CA3AF]">
                      folder
                    </span>
                    <select
                      aria-label="Filter by project"
                      value={selectedProjectFilter}
                      onChange={(e) => setSelectedProjectFilter(e.target.value)}
                      className="px-2 py-1 border-2 border-black dark:border-[#383F50] rounded bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] cursor-pointer outline-none"
                    >
                      <option value="ALL">All Projects</option>
                      <option value="NONE">No Project</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 whitespace-nowrap">
                {viewMode === 'cards' && (
                  <button
                    type="button"
                    onClick={() => setIsCardsTasksDrawerOpen((prev) => !prev)}
                    className={`px-2.5 py-1 border-2 rounded shadow-[1.5px_1.5px_0px_#000] text-[11px] font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isCardsTasksDrawerOpen
                        ? 'bg-[#8B5CF6] text-white border-black'
                        : 'bg-white dark:bg-[#161922] text-slate-900 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-50'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px] leading-none">
                      checklist
                    </span>
                    <span>Tasks ({unscheduledCount})</span>
                  </button>
                )}

                <div className="flex items-center gap-2 text-slate-600 dark:text-[#9CA3AF] font-bold text-[11px]">
                  <span className="material-symbols-outlined text-[15px] leading-none text-slate-400">
                    schedule
                  </span>
                  <span>
                    <strong className="text-black dark:text-[#F3F4F6]">
                      {weekScheduleStats.blocks}
                    </strong>{' '}
                    {weekScheduleStats.blocks === 1 ? 'block' : 'blocks'} ·{' '}
                    <strong className="text-black dark:text-[#F3F4F6]">
                      {weekScheduleStats.hoursScheduled}
                    </strong>{' '}
                    hrs scheduled
                  </span>
                </div>
              </div>
            </div>

            {/* Main View Body */}
            {viewMode === 'timeline' ? (
              <TimelineView
                tasks={tasks}
                scheduledTasks={allFilteredScheduledTasks}
                categories={categories}
                projects={projects}
                weekOffset={weekOffset}
                onSetWeekOffset={setWeekOffset}
                onResetWeekOffset={() => setWeekOffset(0)}
                onBackToCards={() => onChangeViewMode('cards')}
                onTaskClick={onTaskClick}
                onQuickCreateScheduledTask={async (payload) => {
                  await onQuickCreateScheduledTask(payload);
                }}
                onOpenFullBuilderAtSlot={(day, dateStr, timeStr) => {
                  if (onOpenFullBuilderAtSlot) {
                    onOpenFullBuilderAtSlot(day, dateStr, timeStr);
                  } else if (onAddTaskDay) {
                    onAddTaskDay(day, dateStr);
                  }
                }}
                onScheduleOrMoveTask={onScheduleOrMoveTask}
                onQuickAddUnscheduledTask={onQuickAddUnscheduledTask}
                onCreateCategory={onCreateCategory}
                onProjectClick={onProjectClick}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={onUndo}
                onRedo={onRedo}
                isLoading={isLoading}
              />
            ) : (
              /* Existing 7-Day Grid (Preserved Baseline) */
              <div className="flex-1 p-6 overflow-x-auto scrollbar-custom">
                <div className="grid grid-cols-7 gap-4 min-w-[1220px] items-stretch pb-24">
                  {weekDays.map((day, idx) => (
                    <div
                      key={`${day.name}-${day.dateStr}`}
                      style={{ animationDelay: `${idx * 60}ms` }}
                      className="animate-in fade-in slide-in-from-bottom-3 duration-300 fill-mode-both"
                    >
                      <DayColumn
                        day={day}
                        tasks={getTasksForDay(day)}
                        categories={categories}
                        projects={projects}
                        deadlineProjects={getDeadlinesForYmd(projects, day.dateStr)}
                        onProjectClick={onProjectClick}
                        onTaskClick={onTaskClick}
                        onAddTask={(dayName, dateStr) => {
                          if (onAddTaskDay) {
                            onAddTaskDay(dayName, dateStr);
                          } else {
                            onOpenModal('task-chooser');
                          }
                        }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            <FabMenu onOpenModal={onOpenModal} />
          </>
        )}
      </div>

      {/* Slide-Over Tasks Drawer in Cards Mode (Desktop + Mobile Cards) */}
      {activeTab === 'calendar' && viewMode === 'cards' && isCardsTasksDrawerOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex justify-end"
          onClick={() => setIsCardsTasksDrawerOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm h-full p-3 sm:p-4 flex flex-col animate-in slide-in-from-right duration-200"
          >
            <TasksPanel
              tasks={tasks}
              categories={categories}
              projects={projects}
              isLoading={isLoading}
              onTaskClick={(task) => {
                setIsCardsTasksDrawerOpen(false);
                onTaskClick(task);
              }}
              onQuickAddTask={onQuickAddUnscheduledTask}
              onCreateCategory={onCreateCategory}
              onQuickScheduleToday={(task) => {
                const today = weekDays.find((d) => d.isToday) || weekDays[0];
                if (!today) return;
                const iso = `${today.dateStr}T09:00:00.000Z`;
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
              onCollapse={() => setIsCardsTasksDrawerOpen(false)}
              className="flex-1 h-full"
            />
          </div>
        </div>
      )}
    </section>
  );
}
