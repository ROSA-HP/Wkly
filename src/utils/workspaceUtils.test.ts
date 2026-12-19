import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectBreadcrumb,
  buildTodaySummary,
  formatProjectBreadcrumb,
  searchWorkspace,
  syncProjectsForCategoryDelete,
  syncTasksForCategoryDelete,
  syncTasksForProjectDelete,
} from './workspaceUtils.js';
import { Category, Project, Task } from '../types.js';

const mockProjects: Project[] = [
  {
    id: 'p-root',
    userId: 'u1',
    title: 'Summer Training',
    description: 'Track season preparation',
    categoryId: 'cat-train',
    color: 'Pink',
    icon: 'flame',
    status: 'active',
    startDate: '2026-12-01',
    deadline: '2026-12-22',
    parentId: null,
    order: 0,
    notes: [
      {
        id: 'n1',
        text: 'Focus on ankle stiffness drills',
        createdAt: '2026-12-18T10:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
      },
    ],
  },
  {
    id: 'p-sub',
    userId: 'u1',
    title: 'Week 1 Basics',
    description: 'Base mileage',
    categoryId: 'cat-train',
    color: 'Coral',
    icon: 'target',
    status: 'active',
    startDate: '2026-12-10',
    deadline: '2026-12-20',
    parentId: 'p-root',
    order: 0,
    notes: [
      {
        id: 'n2',
        text: 'Check hamstring recovery score',
        createdAt: '2026-12-19T08:00:00.000Z',
        updatedAt: '2026-12-19T08:00:00.000Z',
      },
    ],
  },
  {
    id: 'p-leaf',
    userId: 'u1',
    title: 'Sprint Form',
    description: '',
    categoryId: 'cat-train',
    color: 'Mint',
    icon: 'bolt',
    status: 'active',
    startDate: '2026-12-12',
    deadline: '2026-12-30', // beyond 7 days from Dec 19
    parentId: 'p-sub',
    order: 0,
    notes: [],
  },
  {
    id: 'p-done',
    userId: 'u1',
    title: 'Archived Goal',
    description: '',
    categoryId: 'cat-other',
    color: 'Yellow',
    icon: 'folder',
    status: 'completed',
    startDate: '2026-11-01',
    deadline: '2026-12-20',
    parentId: null,
    order: 1,
    notes: [],
  },
];

const mockTasks: Task[] = [
  {
    id: 't-today-late',
    title: 'Evening Mobility',
    category: 'TRAINING',
    categoryId: 'cat-train',
    projectId: 'p-sub',
    day: 'Saturday',
    time: '06:00 PM',
    duration: '45 min',
    colorTint: 'bg-[#FFD1DC]',
    subtitle: 'Mobility',
    scheduledStart: '2026-12-19T18:00:00.000Z',
    durationMinutes: 45,
    status: 'todo',
    completed: false,
    notes: 'Foam roll quads',
  },
  {
    id: 't-today-early',
    title: 'Morning Strides',
    category: 'TRAINING',
    categoryId: 'cat-train',
    projectId: 'p-leaf',
    day: 'Saturday',
    time: '08:00 AM',
    duration: '30 min',
    colorTint: 'bg-[#FFD1DC]',
    subtitle: 'Track',
    scheduledStart: '2026-12-19T08:00:00.000Z',
    durationMinutes: 30,
    status: 'done',
    completed: true,
  },
  {
    id: 't-overdue',
    title: 'Submit Essay Draft',
    category: 'STUDYING',
    categoryId: 'cat-study',
    projectId: null,
    day: 'Friday',
    time: '02:00 PM',
    duration: '60 min',
    colorTint: 'bg-[#BAE6FD]',
    subtitle: 'Writing',
    scheduledStart: '2026-12-18T14:00:00.000Z',
    dueDate: '2026-12-17',
    status: 'todo',
    completed: false,
  },
  {
    id: 't-past-done',
    title: 'Completed Past Lab',
    category: 'STUDYING',
    categoryId: 'cat-study',
    projectId: null,
    day: 'Thursday',
    time: '10:00 AM',
    duration: '60 min',
    colorTint: 'bg-[#BAE6FD]',
    subtitle: 'Lab',
    scheduledStart: '2026-12-17T10:00:00.000Z',
    status: 'done',
    completed: true,
  },
];

test('buildProjectBreadcrumb & formatProjectBreadcrumb build ordered chain', () => {
  const chain = buildProjectBreadcrumb('p-leaf', mockProjects);
  assert.deepEqual(
    chain.map((p) => p.id),
    ['p-root', 'p-sub', 'p-leaf']
  );
  assert.equal(formatProjectBreadcrumb('p-leaf', mockProjects), 'Summer Training > Week 1 Basics > Sprint Form');
  assert.equal(formatProjectBreadcrumb(null, mockProjects), '');
});

test('buildProjectBreadcrumb handles cyclic parent references safely', () => {
  const cyclic: Project[] = [
    { ...mockProjects[0], id: 'a', parentId: 'b' },
    { ...mockProjects[0], id: 'b', parentId: 'a' },
  ];
  const chain = buildProjectBreadcrumb('a', cyclic);
  assert.equal(chain.length, 2);
});

test('searchWorkspace matches tasks, projects, and notes across fields', () => {
  const res1 = searchWorkspace('hamstring', mockTasks, mockProjects);
  assert.equal(res1.notes.length, 1);
  assert.equal(res1.notes[0].rootProjectId, 'p-root');
  assert.equal(res1.notes[0].breadcrumb, 'Summer Training > Week 1 Basics');

  const res2 = searchWorkspace('foam roll', mockTasks, mockProjects);
  assert.equal(res2.tasks.length, 1);
  assert.equal(res2.tasks[0].id, 't-today-late');

  const res3 = searchWorkspace('season prep', mockTasks, mockProjects);
  assert.equal(res3.projects.length, 1);
  assert.equal(res3.projects[0].id, 'p-root');

  const empty = searchWorkspace('   ', mockTasks, mockProjects);
  assert.equal(empty.tasks.length + empty.projects.length + empty.notes.length, 0);
});

test('buildTodaySummary returns sorted today tasks, overdue tasks, and 7-day deadlines', () => {
  const summary = buildTodaySummary(mockTasks, mockProjects, '2026-12-19');
  assert.deepEqual(
    summary.todayTasks.map((t) => t.id),
    ['t-today-early', 't-today-late']
  );
  assert.deepEqual(
    summary.overdueTasks.map((t) => t.id),
    ['t-overdue']
  );
  assert.deepEqual(
    summary.upcomingDeadlines7d.map((d) => ({ id: d.project.id, days: d.daysRemaining })),
    [
      { id: 'p-sub', days: 1 },
      { id: 'p-root', days: 3 },
    ]
  );
});

test('category & project deletion sync helpers preserve consistency', () => {
  const targetCat: Category = {
    id: 'cat-study',
    userId: 'u1',
    name: 'Studying',
    color: 'Blue',
    icon: 'book-open',
    kind: 'studying',
    order: 1,
  };
  const reassignedTasks = syncTasksForCategoryDelete(mockTasks, 'cat-train', targetCat);
  assert.equal(reassignedTasks.find((t) => t.id === 't-today-late')?.categoryId, 'cat-study');
  assert.equal(reassignedTasks.find((t) => t.id === 't-today-late')?.category, 'STUDYING');

  const reassignedProjects = syncProjectsForCategoryDelete(mockProjects, 'cat-train', 'cat-study');
  assert.equal(reassignedProjects.find((p) => p.id === 'p-root')?.categoryId, 'cat-study');

  const deletedSet = new Set(['p-sub']);
  const unassigned = syncTasksForProjectDelete(mockTasks, deletedSet, 'unassignTasks');
  assert.equal(unassigned.find((t) => t.id === 't-today-late')?.projectId, null);

  const removed = syncTasksForProjectDelete(mockTasks, deletedSet, 'deleteTasks');
  assert.equal(removed.some((t) => t.id === 't-today-late'), false);
  assert.equal(removed.some((t) => t.id === 't-today-early'), true);
});
