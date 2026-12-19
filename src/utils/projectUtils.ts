import {
  Category,
  Project,
  ProjectRollup,
  ProjectStatus,
  ProjectTreeNode,
  Task,
} from '../types.js';
import { formatYmd, parseYmd } from './dateUtils.js';

export interface DeadlineCountdownInfo {
  label: string;
  daysDelta: number | null;
  isOverdue: boolean;
  isDueToday: boolean;
  isDueSoon: boolean; // within 3 days
}

export interface UpcomingDeadlineItem {
  project: Project;
  isSubProject: boolean;
  parentTitle: string | null;
  deadline: string;
  countdown: DeadlineCountdownInfo;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcDayNumber(ymd: string): number | null {
  const parsed = parseYmd(ymd);
  if (!parsed) return null;
  return Math.floor(Date.UTC(parsed.year, parsed.month - 1, parsed.day) / 86400000);
}

/**
 * Formats a YYYY-MM-DD deadline relative to referenceYmd (default: today local YYYY-MM-DD).
 * Examples: "12 days left", "1 day left", "Due today", "3 days overdue".
 */
export function getDeadlineCountdown(
  deadline: string | null | undefined,
  referenceYmd: string = formatYmd(new Date())
): DeadlineCountdownInfo {
  if (!deadline || !YMD_RE.test(deadline)) {
    return {
      label: 'No deadline',
      daysDelta: null,
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
    };
  }

  const targetDay = toUtcDayNumber(deadline);
  const refDay = toUtcDayNumber(referenceYmd);
  if (targetDay === null || refDay === null) {
    return {
      label: 'No deadline',
      daysDelta: null,
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
    };
  }

  const delta = targetDay - refDay;
  if (delta < 0) {
    const abs = Math.abs(delta);
    return {
      label: `${abs} ${abs === 1 ? 'day' : 'days'} overdue`,
      daysDelta: delta,
      isOverdue: true,
      isDueToday: false,
      isDueSoon: false,
    };
  }
  if (delta === 0) {
    return {
      label: 'Due today',
      daysDelta: 0,
      isOverdue: false,
      isDueToday: true,
      isDueSoon: true,
    };
  }
  return {
    label: `${delta} ${delta === 1 ? 'day' : 'days'} left`,
    daysDelta: delta,
    isOverdue: false,
    isDueToday: false,
    isDueSoon: delta <= 3,
  };
}

/**
 * Builds an ordered project tree (roots -> children up to depth 3) sorted by `order`.
 */
export function buildOrderedProjectTree(flatProjects: Project[]): ProjectTreeNode[] {
  const sorted = flatProjects
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const map = new Map<string, ProjectTreeNode>();
  for (const p of sorted) {
    map.set(p.id, { ...p, children: [] });
  }

  const roots: ProjectTreeNode[] = [];
  for (const node of map.values()) {
    if (node.parentId && map.has(node.parentId)) {
      map.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

/**
 * Computes rollups for all projects in one O(P + T) pass on the client or server.
 */
export function computeProjectRollupsMap(
  projects: Project[],
  tasks: Task[],
  referenceYmd: string = formatYmd(new Date())
): Record<string, ProjectRollup> {
  const childrenMap = new Map<string, string[]>();
  const byId = new Map<string, Project>();

  for (const p of projects) {
    byId.set(p.id, p);
    if (p.parentId) {
      const arr = childrenMap.get(p.parentId) || [];
      arr.push(p.id);
      childrenMap.set(p.parentId, arr);
    }
  }

  const collectDescendants = (rootId: string): string[] => {
    const out: string[] = [];
    const queue = [...(childrenMap.get(rootId) || [])];
    const visited = new Set<string>([rootId]);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      out.push(cur);
      for (const kid of childrenMap.get(cur) || []) {
        queue.push(kid);
      }
    }
    return out;
  };

  const tasksByProject = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.projectId) continue;
    const list = tasksByProject.get(t.projectId) || [];
    list.push(t);
    tasksByProject.set(t.projectId, list);
  }

  const rollups: Record<string, ProjectRollup> = {};

  for (const p of projects) {
    const descendants = collectDescendants(p.id);
    const scopeIds = [p.id, ...descendants];

    let totalTasks = 0;
    let doneTasks = 0;
    let inProgressTasks = 0;
    let todoTasks = 0;
    const candidateDeadlines: string[] = [];

    for (const sid of scopeIds) {
      const proj = byId.get(sid);
      if (proj?.deadline && YMD_RE.test(proj.deadline)) {
        candidateDeadlines.push(proj.deadline);
      }
      const pTasks = tasksByProject.get(sid) || [];
      for (const t of pTasks) {
        totalTasks += 1;
        const st = t.status || (t.completed ? 'done' : 'todo');
        if (st === 'done') doneTasks += 1;
        else if (st === 'in_progress') inProgressTasks += 1;
        else todoTasks += 1;

        if (st !== 'done' && t.dueDate && YMD_RE.test(t.dueDate)) {
          candidateDeadlines.push(t.dueDate);
        }
      }
    }

    candidateDeadlines.sort();
    const upcoming = candidateDeadlines.find((d) => d >= referenceYmd);
    const nextDeadline = upcoming || candidateDeadlines[0] || null;
    const progress = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 1000) / 1000 : 0;

    rollups[p.id] = {
      projectId: p.id,
      totalTasks,
      doneTasks,
      inProgressTasks,
      todoTasks,
      progress,
      descendantCount: descendants.length,
      nextDeadline,
    };
  }

  return rollups;
}

/**
 * Returns upcoming & overdue deadlines across all non-completed, non-archived projects & sub-projects,
 * sorted chronologically (most overdue / nearest first).
 */
export function getUpcomingDeadlines(
  projects: Project[],
  referenceYmd: string = formatYmd(new Date()),
  limit: number = 12
): UpcomingDeadlineItem[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const items: UpcomingDeadlineItem[] = [];

  for (const p of projects) {
    if (!p.deadline || !YMD_RE.test(p.deadline)) continue;
    if (p.status === 'completed' || p.status === 'archived') continue;
    const parent = p.parentId ? byId.get(p.parentId) : undefined;
    items.push({
      project: p,
      isSubProject: Boolean(p.parentId),
      parentTitle: parent ? parent.title : null,
      deadline: p.deadline,
      countdown: getDeadlineCountdown(p.deadline, referenceYmd),
    });
  }

  items.sort((a, b) => a.deadline.localeCompare(b.deadline));
  return items.slice(0, limit);
}

/**
 * Filters root projects by status (`ALL` or specific status) and categoryId (`ALL` or specific id).
 */
export function filterRootProjects(
  projects: Project[],
  statusFilter: 'ALL' | ProjectStatus,
  categoryFilter: string
): Project[] {
  return projects
    .filter((p) => !p.parentId)
    .filter((p) => (statusFilter === 'ALL' ? true : p.status === statusFilter))
    .filter((p) => (categoryFilter === 'ALL' ? true : p.categoryId === categoryFilter))
    .slice()
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * Returns all projects/sub-projects whose deadline matches a given calendar YYYY-MM-DD date.
 */
export function getDeadlinesForYmd(projects: Project[], ymd: string): Project[] {
  if (!ymd) return [];
  return projects.filter(
    (p) => p.deadline === ymd && p.status !== 'archived'
  );
}

/**
 * Computes the depth (1..3) of a project node within the flat project array.
 */
export function getProjectNodeDepth(projectId: string, projects: Project[]): number {
  const byId = new Map(projects.map((p) => [p.id, p]));
  let depth = 0;
  let cur: string | null = projectId;
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) break;
    seen.add(cur);
    const node = byId.get(cur);
    if (!node) break;
    depth += 1;
    cur = node.parentId;
  }
  return depth;
}

/**
 * Resolves a Material Symbols icon name for a project's icon string or linked category.
 */
export function getProjectMaterialIcon(
  project?: Pick<Project, 'icon' | 'categoryId'> | null,
  categories: Category[] = []
): string {
  const raw = (project?.icon || '').toLowerCase();
  const map: Record<string, string> = {
    folder: 'folder',
    fitness_center: 'fitness_center',
    dumbbell: 'fitness_center',
    school: 'school',
    menu_book: 'menu_book',
    'book-open': 'menu_book',
    rocket: 'rocket_launch',
    rocket_launch: 'rocket_launch',
    trophy: 'emoji_events',
    emoji_events: 'emoji_events',
    target: 'track_changes',
    track_changes: 'track_changes',
    science: 'biotech',
    biotech: 'biotech',
    work: 'work',
    briefcase: 'work',
    flag: 'flag',
    sparkles: 'auto_awesome',
    auto_awesome: 'auto_awesome',
  };
  if (raw && map[raw]) return map[raw];
  if (project?.categoryId) {
    const cat = categories.find((c) => c.id === project.categoryId);
    if (cat?.kind === 'training') return 'fitness_center';
    if (cat?.kind === 'studying') return 'menu_book';
  }
  return 'folder';
}

export const PROJECT_ICON_OPTIONS: Array<{ id: string; icon: string; label: string }> = [
  { id: 'folder', icon: 'folder', label: 'Folder' },
  { id: 'fitness_center', icon: 'fitness_center', label: 'Training' },
  { id: 'school', icon: 'school', label: 'Academic' },
  { id: 'trophy', icon: 'emoji_events', label: 'Competition' },
  { id: 'target', icon: 'track_changes', label: 'Milestone' },
  { id: 'rocket_launch', icon: 'rocket_launch', label: 'Launch' },
  { id: 'biotech', icon: 'biotech', label: 'Research' },
  { id: 'work', icon: 'work', label: 'Career' },
];
