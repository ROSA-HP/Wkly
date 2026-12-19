import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderedProjectTree,
  computeProjectRollupsMap,
  filterRootProjects,
  getDeadlineCountdown,
  getDeadlinesForYmd,
  getProjectNodeDepth,
  getUpcomingDeadlines,
} from './projectUtils.js';
import { Project, Task } from '../types.js';

function makeProject(overrides: Partial<Project>): Project {
  return {
    id: overrides.id || 'p-1',
    title: overrides.title || 'Project',
    description: overrides.description || '',
    categoryId: overrides.categoryId ?? null,
    color: overrides.color || 'Lavender',
    icon: overrides.icon || 'folder',
    status: overrides.status || 'active',
    startDate: overrides.startDate ?? null,
    deadline: overrides.deadline ?? null,
    parentId: overrides.parentId ?? null,
    order: overrides.order ?? 0,
    notes: overrides.notes || [],
  };
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: overrides.id || 't-1',
    title: overrides.title || 'Task',
    category: overrides.category || 'TRAINING',
    day: overrides.day || 'Monday',
    time: overrides.time || '09:00 AM',
    duration: overrides.duration || '60 min',
    colorTint: overrides.colorTint || 'bg-[#FFD1DC]',
    subtitle: overrides.subtitle || '',
    ...overrides,
  };
}

test('getDeadlineCountdown formats future, today, overdue, and empty deadlines', () => {
  const future = getDeadlineCountdown('2026-12-30', '2026-12-18');
  assert.equal(future.label, '12 days left');
  assert.equal(future.isOverdue, false);
  assert.equal(future.daysDelta, 12);

  const soon = getDeadlineCountdown('2026-12-19', '2026-12-18');
  assert.equal(soon.label, '1 day left');
  assert.equal(soon.isDueSoon, true);

  const today = getDeadlineCountdown('2026-12-18', '2026-12-18');
  assert.equal(today.label, 'Due today');
  assert.equal(today.isDueToday, true);

  const overdue = getDeadlineCountdown('2026-12-15', '2026-12-18');
  assert.equal(overdue.label, '3 days overdue');
  assert.equal(overdue.isOverdue, true);

  const none = getDeadlineCountdown(null, '2026-12-18');
  assert.equal(none.label, 'No deadline');
  assert.equal(none.daysDelta, null);
});

test('computeProjectRollupsMap aggregates tasks across nested sub-projects up to depth 3', () => {
  const projects: Project[] = [
    makeProject({ id: 'root', title: 'Summer Training', deadline: '2026-12-31' }),
    makeProject({ id: 'sub1', title: 'Week 1 Basics', parentId: 'root', deadline: '2026-12-20', order: 0 }),
    makeProject({ id: 'sub2', title: 'Week 2 Practice', parentId: 'root', deadline: '2026-12-25', order: 1 }),
    makeProject({ id: 'leaf', title: 'Sprint Block', parentId: 'sub1', deadline: '2026-12-19', order: 0 }),
  ];

  const tasks: Task[] = [
    makeTask({ id: 't1', projectId: 'root', status: 'done', completed: true }),
    makeTask({ id: 't2', projectId: 'sub1', status: 'todo', completed: false }),
    makeTask({ id: 't3', projectId: 'leaf', status: 'done', completed: true }),
    makeTask({ id: 't4', projectId: 'sub2', status: 'in_progress', completed: false }),
  ];

  const rollups = computeProjectRollupsMap(projects, tasks, '2026-12-18');
  assert.equal(rollups['root'].totalTasks, 4);
  assert.equal(rollups['root'].doneTasks, 2);
  assert.equal(rollups['root'].progress, 0.5);
  assert.equal(rollups['root'].descendantCount, 3);
  assert.equal(rollups['root'].nextDeadline, '2026-12-19');

  assert.equal(rollups['sub1'].totalTasks, 2);
  assert.equal(rollups['sub1'].doneTasks, 1);
  assert.equal(rollups['sub1'].progress, 0.5);
  assert.equal(rollups['sub1'].descendantCount, 1);

  assert.equal(getProjectNodeDepth('leaf', projects), 3);
});

test('getUpcomingDeadlines sorts chronologically and excludes completed/archived', () => {
  const projects: Project[] = [
    makeProject({ id: 'p1', title: 'Summer Training', deadline: '2026-12-28', status: 'active' }),
    makeProject({
      id: 'p2',
      title: 'Week 1 Basics',
      parentId: 'p1',
      deadline: '2026-12-16',
      status: 'active',
    }),
    makeProject({ id: 'p3', title: 'Old Goal', deadline: '2026-12-10', status: 'completed' }),
    makeProject({ id: 'p4', title: 'Archived Goal', deadline: '2026-12-11', status: 'archived' }),
  ];

  const upcoming = getUpcomingDeadlines(projects, '2026-12-18');
  assert.equal(upcoming.length, 2);
  assert.equal(upcoming[0].project.id, 'p2');
  assert.equal(upcoming[0].isSubProject, true);
  assert.equal(upcoming[0].parentTitle, 'Summer Training');
  assert.equal(upcoming[0].countdown.isOverdue, true);
  assert.equal(upcoming[1].project.id, 'p1');
});

test('filterRootProjects filters only root nodes by status and category', () => {
  const projects: Project[] = [
    makeProject({ id: 'r1', status: 'active', categoryId: 'cat-1', order: 2 }),
    makeProject({ id: 'r2', status: 'paused', categoryId: 'cat-2', order: 1 }),
    makeProject({ id: 'c1', parentId: 'r1', status: 'active', categoryId: 'cat-1', order: 0 }),
  ];

  assert.deepEqual(
    filterRootProjects(projects, 'ALL', 'ALL').map((p) => p.id),
    ['r2', 'r1']
  );
  assert.deepEqual(
    filterRootProjects(projects, 'active', 'cat-1').map((p) => p.id),
    ['r1']
  );
});

test('buildOrderedProjectTree and getDeadlinesForYmd handle hierarchy and day flags', () => {
  const projects: Project[] = [
    makeProject({ id: 'r1', title: 'Root', deadline: '2026-12-20', order: 0 }),
    makeProject({ id: 's2', title: 'Second', parentId: 'r1', deadline: '2026-12-20', order: 2 }),
    makeProject({ id: 's1', title: 'First', parentId: 'r1', order: 1 }),
    makeProject({ id: 'arch', title: 'Archived', deadline: '2026-12-20', status: 'archived' }),
  ];

  const tree = buildOrderedProjectTree(projects);
  assert.equal(tree.length, 2); // r1 and arch
  assert.deepEqual(
    tree[0].children.map((c) => c.id),
    ['s1', 's2']
  );

  const flags = getDeadlinesForYmd(projects, '2026-12-20');
  assert.deepEqual(
    flags.map((f) => f.id),
    ['r1', 's2']
  );
});
