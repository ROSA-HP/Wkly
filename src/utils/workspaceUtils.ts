import { AllowedColorName, Category, Project, ProjectNote, Task } from '../types.js';

function parseYmdUtcMs(ymd: string): number {
  const [y, m, d] = ymd.slice(0, 10).split('-').map((n) => parseInt(n, 10));
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}

function addDaysYmd(ymd: string, days: number): string {
  const dt = new Date(parseYmdUtcMs(ymd) + days * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  return Math.round((parseYmdUtcMs(toYmd) - parseYmdUtcMs(fromYmd)) / 86400000);
}

export interface ProjectNoteSearchHit {
  projectId: string;
  rootProjectId: string;
  projectTitle: string;
  breadcrumb: string;
  color: AllowedColorName;
  note: ProjectNote;
}

export interface WorkspaceSearchResults {
  tasks: Task[];
  projects: Project[];
  notes: ProjectNoteSearchHit[];
}

export interface TodaySummaryData {
  todayYmd: string;
  todayTasks: Task[];
  overdueTasks: Task[];
  upcomingDeadlines7d: Array<{
    project: Project;
    daysRemaining: number;
    breadcrumb: string;
  }>;
}

/**
 * Returns the ancestor chain [root, ..., target] for a projectId with cycle protection.
 */
export function buildProjectBreadcrumb(
  projectId: string | null | undefined,
  projects: Project[]
): Project[] {
  if (!projectId) return [];
  const byId = new Map<string, Project>();
  for (const p of projects) {
    byId.set(p.id, p);
  }

  const chain: Project[] = [];
  const visited = new Set<string>();
  let current = byId.get(projectId);

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.push(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }

  return chain.reverse();
}

export function formatProjectBreadcrumb(
  projectId: string | null | undefined,
  projects: Project[]
): string {
  const chain = buildProjectBreadcrumb(projectId, projects);
  return chain.map((p) => p.title).join(' > ');
}

export function isTaskDone(task: Task): boolean {
  return Boolean(task.completed || task.status === 'done');
}

export function getTaskScheduleYmd(task: Task): string | null {
  if (task.scheduledStart === null) return null;
  if (task.scheduledStart && /^\d{4}-\d{2}-\d{2}/.test(task.scheduledStart)) {
    return task.scheduledStart.slice(0, 10);
  }
  const iso = task.date || task.details?.isoDate;
  if (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return iso.slice(0, 10);
  }
  return null;
}

function getTaskSortMinutes(task: Task): number {
  if (task.scheduledStart) {
    const d = new Date(task.scheduledStart);
    if (!isNaN(d.getTime())) {
      return d.getUTCHours() * 60 + d.getUTCMinutes();
    }
  }
  if (task.time) {
    const match = task.time.trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const mins = parseInt(match[2], 10) || 0;
      const period = match[3] ? match[3].toUpperCase() : null;
      if (period === 'PM' && hours < 12) hours += 12;
      if (period === 'AM' && hours === 12) hours = 0;
      return hours * 60 + mins;
    }
  }
  return 9999;
}

/**
 * Case-insensitive search across tasks, projects, and project notes.
 */
export function searchWorkspace(
  query: string,
  tasks: Task[],
  projects: Project[]
): WorkspaceSearchResults {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return { tasks: [], projects: [], notes: [] };
  }

  const projectById = new Map<string, Project>();
  for (const p of projects) {
    projectById.set(p.id, p);
  }

  const matchedTasks = tasks.filter((t) => {
    const title = (t.title || t.taskName || '').toLowerCase();
    const subtitle = (t.subtitle || '').toLowerCase();
    const notes = (t.notes || '').toLowerCase();
    const detailNotes = (t.details?.notes || '').toLowerCase();
    const projName = t.projectId ? (projectById.get(t.projectId)?.title || '').toLowerCase() : '';
    const checklistMatch = Array.isArray(t.checklist)
      ? t.checklist.some((c) => (c.text || '').toLowerCase().includes(trimmed))
      : false;
    return (
      title.includes(trimmed) ||
      subtitle.includes(trimmed) ||
      notes.includes(trimmed) ||
      detailNotes.includes(trimmed) ||
      projName.includes(trimmed) ||
      checklistMatch
    );
  });

  const matchedProjects = projects.filter((p) => {
    const title = (p.title || '').toLowerCase();
    const desc = (p.description || '').toLowerCase();
    return title.includes(trimmed) || desc.includes(trimmed);
  });

  const matchedNotes: ProjectNoteSearchHit[] = [];
  for (const p of projects) {
    if (!Array.isArray(p.notes) || p.notes.length === 0) continue;
    const chain = buildProjectBreadcrumb(p.id, projects);
    const rootProjectId = chain.length > 0 ? chain[0].id : p.id;
    const breadcrumb = chain.map((item) => item.title).join(' > ') || p.title;

    for (const note of p.notes) {
      if ((note.text || '').toLowerCase().includes(trimmed)) {
        matchedNotes.push({
          projectId: p.id,
          rootProjectId,
          projectTitle: p.title,
          breadcrumb,
          color: p.color,
          note,
        });
      }
    }
  }

  matchedNotes.sort((a, b) => (b.note.createdAt || '').localeCompare(a.note.createdAt || ''));

  return {
    tasks: matchedTasks.slice(0, 25),
    projects: matchedProjects.slice(0, 15),
    notes: matchedNotes.slice(0, 20),
  };
}

/**
 * Builds the Today Summary:
 * - todayTasks: scheduled for todayYmd (sorted chronologically)
 * - overdueTasks: incomplete tasks with dueDate < todayYmd OR scheduledStart date < todayYmd
 * - upcomingDeadlines7d: non-completed/non-archived projects/sub-projects due between todayYmd and todayYmd + 7 days
 */
export function buildTodaySummary(
  tasks: Task[],
  projects: Project[],
  todayYmd: string
): TodaySummaryData {
  const maxYmd = addDaysYmd(todayYmd, 7);

  const todayTasks = tasks
    .filter((t) => getTaskScheduleYmd(t) === todayYmd)
    .slice()
    .sort((a, b) => getTaskSortMinutes(a) - getTaskSortMinutes(b));

  const overdueTasks = tasks
    .filter((t) => {
      if (isTaskDone(t)) return false;
      const dueYmd = t.dueDate && /^\d{4}-\d{2}-\d{2}/.test(t.dueDate) ? t.dueDate.slice(0, 10) : null;
      const schedYmd = getTaskScheduleYmd(t);
      if (dueYmd && dueYmd < todayYmd) return true;
      if (schedYmd && schedYmd < todayYmd) return true;
      return false;
    })
    .slice()
    .sort((a, b) => {
      const aDate = a.dueDate?.slice(0, 10) || getTaskScheduleYmd(a) || '9999-99-99';
      const bDate = b.dueDate?.slice(0, 10) || getTaskScheduleYmd(b) || '9999-99-99';
      return aDate.localeCompare(bDate);
    });

  const upcomingDeadlines7d = projects
    .filter(
      (p) =>
        p.status !== 'completed' &&
        p.status !== 'archived' &&
        Boolean(p.deadline) &&
        p.deadline! >= todayYmd &&
        p.deadline! <= maxYmd
    )
    .map((p) => ({
      project: p,
      daysRemaining: diffDaysYmd(todayYmd, p.deadline!),
      breadcrumb: formatProjectBreadcrumb(p.id, projects),
    }))
    .sort((a, b) => a.daysRemaining - b.daysRemaining || a.project.title.localeCompare(b.project.title));

  return {
    todayYmd,
    todayTasks,
    overdueTasks,
    upcomingDeadlines7d,
  };
}

export function mapCategoryKindToLegacy(kind?: Category['kind']): 'TRAINING' | 'STUDYING' | 'OTHER' {
  if (kind === 'training') return 'TRAINING';
  if (kind === 'studying') return 'STUDYING';
  return 'OTHER';
}

export function syncTasksForCategoryDelete(
  tasks: Task[],
  deletedCategoryId: string,
  targetCategory: Category | null
): Task[] {
  if (!targetCategory) return tasks;
  const legacy = mapCategoryKindToLegacy(targetCategory.kind);
  return tasks.map((t) =>
    t.categoryId === deletedCategoryId
      ? { ...t, categoryId: targetCategory.id, category: legacy }
      : t
  );
}

export function syncProjectsForCategoryDelete(
  projects: Project[],
  deletedCategoryId: string,
  targetCategoryId: string | null
): Project[] {
  return projects.map((p) =>
    p.categoryId === deletedCategoryId ? { ...p, categoryId: targetCategoryId } : p
  );
}

export function syncTasksForProjectDelete(
  tasks: Task[],
  deletedProjectIds: Set<string>,
  mode: 'deleteTasks' | 'unassignTasks'
): Task[] {
  if (mode === 'deleteTasks') {
    return tasks.filter((t) => !t.projectId || !deletedProjectIds.has(t.projectId));
  }
  return tasks.map((t) =>
    t.projectId && deletedProjectIds.has(t.projectId) ? { ...t, projectId: null } : t
  );
}
