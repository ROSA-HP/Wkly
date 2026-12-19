import { useMemo, useState } from 'react';
import {
  Category,
  CategoryKind,
  Project,
  ProjectRollup,
  ProjectStatus,
  Task,
} from '../../types';
import { COLOR_NAME_THEMES, getCategoryMaterialIcon } from '../../utils/colorThemes';
import { formatYmd } from '../../utils/dateUtils';
import {
  computeProjectRollupsMap,
  filterRootProjects,
  getDeadlineCountdown,
  getProjectMaterialIcon,
  getUpcomingDeadlines,
} from '../../utils/projectUtils';
import { CreateProjectPayload, NewProjectModal } from './NewProjectModal';
import { ProjectDetailView } from './ProjectDetailView';
import { ProjectProgressRing } from './ProjectProgressRing';

interface ProjectsViewProps {
  projects: Project[];
  tasks: Task[];
  categories: Category[];
  selectedProjectId: string | null;
  onSelectProjectId: (projectId: string | null) => void;
  onCreateProject: (payload: CreateProjectPayload) => Promise<Project | null>;
  onUpdateProject: (projectId: string, patch: Partial<Project>) => Promise<Project | null>;
  onDeleteProject: (projectId: string, mode: 'deleteTasks' | 'unassignTasks') => Promise<void>;
  onReorderProjects: (
    items: Array<{ id: string; parentId?: string | null; order: number }>
  ) => Promise<void>;
  onAddNote: (projectId: string, text: string) => Promise<void>;
  onUpdateNote: (projectId: string, noteId: string, text: string) => Promise<void>;
  onDeleteNote: (projectId: string, noteId: string) => Promise<void>;
  onCreateTask: (payload: Omit<Task, 'id'>) => Promise<Task | null>;
  onUpdateTask: (taskId: string, patch: Partial<Task>, historyLabel?: string) => Promise<void>;
  onTaskClick: (task: Task) => void;
  onOpenStructuredTaskModal: (project: Project, categoryKind: CategoryKind) => void;
}

const STATUS_FILTERS: Array<{ id: 'ALL' | ProjectStatus; label: string }> = [
  { id: 'ALL', label: 'All Statuses' },
  { id: 'active', label: 'Active' },
  { id: 'paused', label: 'Paused' },
  { id: 'completed', label: 'Completed' },
  { id: 'archived', label: 'Archived' },
];

const STATUS_CHIP_STYLE: Record<ProjectStatus, string> = {
  active: 'bg-emerald-200 text-emerald-950 dark:bg-[#0A291E] dark:text-[#34D399]',
  paused: 'bg-amber-200 text-amber-950 dark:bg-[#292312] dark:text-[#FBBF24]',
  completed: 'bg-sky-200 text-sky-950 dark:bg-[#132637] dark:text-[#38BDF8]',
  archived: 'bg-slate-200 text-slate-800 dark:bg-[#1E232E] dark:text-[#9CA3AF]',
};

export function ProjectsView({
  projects,
  tasks,
  categories,
  selectedProjectId,
  onSelectProjectId,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onReorderProjects,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onCreateTask,
  onUpdateTask,
  onTaskClick,
  onOpenStructuredTaskModal,
}: ProjectsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | ProjectStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);

  const todayYmd = formatYmd(new Date());

  const rollups: Record<string, ProjectRollup> = useMemo(
    () => computeProjectRollupsMap(projects, tasks, todayYmd),
    [projects, tasks, todayYmd]
  );

  const upcomingDeadlines = useMemo(
    () => getUpcomingDeadlines(projects, todayYmd, 10),
    [projects, todayYmd]
  );

  const visibleRootProjects = useMemo(
    () => filterRootProjects(projects, statusFilter, categoryFilter),
    [projects, statusFilter, categoryFilter]
  );

  // Resolve root project when selectedProjectId points to either a root or nested sub-project
  const resolvedSelection = useMemo(() => {
    if (!selectedProjectId) return null;
    const byId = new Map(projects.map((p) => [p.id, p]));
    const target = byId.get(selectedProjectId);
    if (!target) return null;
    let root = target;
    const seen = new Set<string>([root.id]);
    while (root.parentId && byId.has(root.parentId) && !seen.has(root.parentId)) {
      root = byId.get(root.parentId)!;
      seen.add(root.id);
    }
    return { root, selectedId: target.id };
  }, [selectedProjectId, projects]);

  if (resolvedSelection) {
    return (
      <ProjectDetailView
        rootProject={resolvedSelection.root}
        initialSelectedProjectId={resolvedSelection.selectedId}
        allProjects={projects}
        rollups={rollups}
        tasks={tasks}
        categories={categories}
        onBack={() => onSelectProjectId(null)}
        onUpdateProject={onUpdateProject}
        onCreateProject={onCreateProject}
        onDeleteProject={async (pid, mode) => {
          await onDeleteProject(pid, mode);
          onSelectProjectId(null);
        }}
        onReorderProjects={onReorderProjects}
        onAddNote={onAddNote}
        onUpdateNote={onUpdateNote}
        onDeleteNote={onDeleteNote}
        onCreateTask={onCreateTask}
        onUpdateTask={onUpdateTask}
        onTaskClick={onTaskClick}
        onOpenStructuredTaskModal={onOpenStructuredTaskModal}
      />
    );
  }

  return (
    <div className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5 font-display pb-20 animate-in fade-in">
      {/* Top Upcoming Deadlines Strip */}
      <section className="bg-white dark:bg-[#161922] border-2 border-black dark:border-[#383F50] rounded-2xl shadow-[4px_4px_0px_#000] p-3.5 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-rose-100 dark:bg-[#2A161D] border-2 border-black dark:border-[#FB7185] text-rose-600 dark:text-[#FB7185] flex items-center justify-center">
              <span className="material-symbols-outlined text-[15px] leading-none">flag</span>
            </span>
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-[#F3F4F6]">
              Upcoming Deadlines
            </h2>
          </div>
          <span className="text-[11px] font-bold text-slate-500 dark:text-[#9CA3AF]">
            Click any milestone to open
          </span>
        </div>

        {upcomingDeadlines.length > 0 ? (
          <div className="flex items-stretch gap-2.5 overflow-x-auto scrollbar-custom pb-1">
            {upcomingDeadlines.map((item) => {
              const theme = COLOR_NAME_THEMES[item.project.color] || COLOR_NAME_THEMES.Lavender;
              return (
                <button
                  key={item.project.id}
                  type="button"
                  onClick={() => onSelectProjectId(item.project.id)}
                  className={`min-w-[205px] max-w-[240px] text-left p-2.5 rounded-xl border-2 border-black dark:border-[#383F50] shadow-[2px_2px_0px_#000] flex flex-col justify-between gap-1.5 shrink-0 cursor-pointer transition-transform hover:-translate-y-0.5 ${
                    item.countdown.isOverdue
                      ? 'bg-rose-50 dark:bg-[#2A161D] border-rose-600 dark:border-[#FB7185]'
                      : 'bg-[#FCF9F8] dark:bg-[#10141C]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-full border border-black shrink-0 ${theme.swatchBg}`} />
                      <span className="text-xs font-black text-slate-900 dark:text-[#F3F4F6] truncate">
                        {item.project.title}
                      </span>
                    </span>
                  </div>
                  {item.parentTitle && (
                    <div className="text-[10px] font-bold text-slate-500 dark:text-[#9CA3AF] truncate">
                      {item.parentTitle}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono pt-0.5">
                    <span className="text-slate-600 dark:text-[#D1D5DB]">{item.deadline}</span>
                    <span
                      className={`font-black ${
                        item.countdown.isOverdue
                          ? 'text-rose-600 dark:text-[#FB7185]'
                          : item.countdown.isDueSoon
                          ? 'text-amber-700 dark:text-[#FBBF24]'
                          : 'text-emerald-700 dark:text-[#34D399]'
                      }`}
                    >
                      {item.countdown.label}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-xs font-bold text-slate-500 dark:text-[#9CA3AF]">
            No active deadlines set. Open a project to assign a target deadline.
          </p>
        )}
      </section>

      {/* Filter Bar + "+ New project" CTA */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((sf) => {
              const active = statusFilter === sf.id;
              return (
                <button
                  key={sf.id}
                  type="button"
                  onClick={() => setStatusFilter(sf.id)}
                  className={`px-2.5 py-1 rounded-lg border-2 text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#8B5CF6] text-white border-black'
                      : 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50] hover:bg-slate-50'
                  }`}
                >
                  {sf.label}
                </button>
              );
            })}
          </div>

          <div className="h-5 w-[2px] bg-black/15 dark:bg-white/15 hidden sm:block" />

          {/* Category Chips */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg border-2 text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] cursor-pointer ${
                categoryFilter === 'ALL'
                  ? 'bg-black text-white dark:bg-white dark:text-black border-black'
                  : 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50]'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => {
              const active = categoryFilter === cat.id;
              const catTheme = COLOR_NAME_THEMES[cat.color] || COLOR_NAME_THEMES.Yellow;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 py-1 rounded-lg border-2 text-[11px] font-black shadow-[1.5px_1.5px_0px_#000] flex items-center gap-1 cursor-pointer ${
                    active
                      ? `${catTheme.cardClasses} text-slate-900 dark:text-[#F3F4F6]`
                      : 'bg-white dark:bg-[#161922] text-slate-800 dark:text-[#F3F4F6] border-black dark:border-[#383F50]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[13px] leading-none">
                    {getCategoryMaterialIcon(cat)}
                  </span>
                  <span>{cat.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsNewModalOpen(true)}
          className="px-4 py-2 bg-[#8B5CF6] hover:bg-[#7C3AED] text-white border-2 border-black rounded-xl text-xs font-black uppercase tracking-wider shadow-[3px_3px_0px_#000] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-transform active:translate-x-0.5 active:translate-y-0.5"
        >
          <span className="material-symbols-outlined text-[16px] leading-none text-yellow-300">
            create_new_folder
          </span>
          <span>+ New project</span>
        </button>
      </div>

      {/* Root Projects Neo-Brutalist Grid */}
      {visibleRootProjects.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleRootProjects.map((project) => {
            const theme = COLOR_NAME_THEMES[project.color] || COLOR_NAME_THEMES.Lavender;
            const cat = categories.find((c) => c.id === project.categoryId) || null;
            const rollup = rollups[project.id] || {
              projectId: project.id,
              totalTasks: 0,
              doneTasks: 0,
              inProgressTasks: 0,
              todoTasks: 0,
              progress: 0,
              descendantCount: 0,
              nextDeadline: project.deadline,
            };
            const deadlineInfo = getDeadlineCountdown(project.deadline, todayYmd);

            return (
              <div
                key={project.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectProjectId(project.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectProjectId(project.id);
                  }
                }}
                className={`group rounded-2xl border-2 p-4 sm:p-5 shadow-[4px_4px_0px_#000] dark:shadow-[4px_4px_0px_#000] flex flex-col justify-between gap-4 cursor-pointer transition-all hover:-translate-y-0.5 ${theme.cardClasses}`}
              >
                <div className="space-y-3">
                  {/* Top Row: Category + Status + Icon */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {cat && (
                        <span
                          className={`px-2 py-0.5 text-[10px] font-black uppercase border-2 rounded flex items-center gap-1 ${theme.badgeClasses}`}
                        >
                          <span className="material-symbols-outlined text-[12px] leading-none">
                            {getCategoryMaterialIcon(cat)}
                          </span>
                          <span>{cat.name}</span>
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 text-[10px] font-black uppercase border-2 border-black rounded ${STATUS_CHIP_STYLE[project.status]}`}
                      >
                        {project.status}
                      </span>
                    </div>

                    <span className="w-9 h-9 rounded-xl bg-white/80 dark:bg-[#0B0D11]/80 border-2 border-black flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px] leading-none text-slate-900 dark:text-[#F3F4F6]">
                        {getProjectMaterialIcon(project, categories)}
                      </span>
                    </span>
                  </div>

                  {/* Title + Description + Ring */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-black text-slate-900 dark:text-[#F3F4F6] leading-snug group-hover:underline">
                        {project.title}
                      </h3>
                      {project.description && (
                        <p className="text-xs font-medium text-slate-700 dark:text-[#D1D5DB] line-clamp-2 mt-1">
                          {project.description}
                        </p>
                      )}
                    </div>
                    <ProjectProgressRing
                      progress={rollup.progress}
                      size={56}
                      strokeWidth={6}
                      accentHex={theme.accentHex}
                    />
                  </div>
                </div>

                {/* Footer: Deadline Countdown + Counts */}
                <div className="pt-3 border-t-2 border-black/15 dark:border-white/15 flex items-center justify-between gap-2 text-xs font-bold">
                  <div className="flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[15px] leading-none">
                      {deadlineInfo.isOverdue ? 'warning' : 'flag'}
                    </span>
                    <span
                      className={
                        deadlineInfo.isOverdue
                          ? 'text-rose-700 dark:text-[#FB7185] font-black'
                          : 'text-slate-900 dark:text-[#F3F4F6]'
                      }
                    >
                      {deadlineInfo.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 text-[11px] font-mono text-slate-800 dark:text-[#D1D5DB]">
                    <span>{rollup.descendantCount} sub</span>
                    <span>
                      {rollup.doneTasks}/{rollup.totalTasks} tasks
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-10 text-center bg-white dark:bg-[#161922] border-2 border-dashed border-black/40 dark:border-[#383F50] rounded-2xl space-y-3">
          <p className="text-sm font-black text-slate-800 dark:text-[#F3F4F6]">
            No projects match the selected filters.
          </p>
          <button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            className="px-4 py-2 bg-[#8B5CF6] text-white border-2 border-black rounded-lg text-xs font-black shadow-[2px_2px_0px_#000] cursor-pointer"
          >
            + New project
          </button>
        </div>
      )}

      <NewProjectModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        categories={categories}
        onCreateProject={async (payload) => {
          const created = await onCreateProject(payload);
          if (created) onSelectProjectId(created.id);
        }}
      />
    </div>
  );
}
