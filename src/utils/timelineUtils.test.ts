import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignOverlapLanes,
  buildScheduledStartIso,
  computeFitHourWidth,
  filterUnscheduledTasks,
  formatMinutesLabel,
  formatTimeRange,
  getTaskChecklistProgress,
  getTaskScheduledWindow,
  getTimelineWeekDays,
  groupUnscheduledTasks,
  parseQuickAddInput,
  snapDurationTo15,
  snapMinutesTo15,
} from './timelineUtils.ts';
import { Project, Task } from '../types.ts';

function makeTask(partial: Partial<Task> & { id: string }): Task {
  return {
    title: 'Sample Task',
    category: 'OTHER',
    day: 'Monday',
    time: '09:00 AM',
    duration: '60 min',
    colorTint: 'bg-[#FEF08A]',
    subtitle: '',
    scheduledStart: '2026-10-05T09:00:00.000Z',
    durationMinutes: 60,
    ...partial,
  };
}

test('getTimelineWeekDays respects weekStartDay and showWeekends', () => {
  const ref = new Date(2026, 9, 7, 12, 0, 0); // Wednesday Oct 7, 2026
  const monFull = getTimelineWeekDays(0, { weekStartDay: 'Monday', showWeekends: true }, ref);
  assert.equal(monFull.length, 7);
  assert.equal(monFull[0].name, 'Monday');
  assert.equal(monFull[0].dateStr, '2026-10-05');
  assert.equal(monFull[6].name, 'Sunday');

  const satFull = getTimelineWeekDays(0, { weekStartDay: 'Saturday', showWeekends: true }, ref);
  assert.equal(satFull.length, 7);
  assert.equal(satFull[0].name, 'Saturday');
  assert.equal(satFull[0].dateStr, '2026-10-03');
  assert.equal(satFull[6].name, 'Friday');

  const weekdaysOnly = getTimelineWeekDays(0, { weekStartDay: 'Monday', showWeekends: false }, ref);
  assert.equal(weekdaysOnly.length, 5);
  assert.ok(!weekdaysOnly.some((d) => d.name === 'Saturday' || d.name === 'Sunday'));
});

test('getTaskScheduledWindow reads scheduledStart and durationMinutes and returns null when unscheduled', () => {
  const unscheduled = makeTask({ id: 'u1', scheduledStart: null });
  assert.equal(getTaskScheduledWindow(unscheduled), null);

  const scheduled = makeTask({
    id: 's1',
    scheduledStart: '2026-10-06T14:30:00.000Z',
    durationMinutes: 90,
  });
  const win = getTaskScheduledWindow(scheduled);
  assert.ok(win);
  assert.equal(win.ymd, '2026-10-06');
  assert.equal(win.startMinutes, 14 * 60 + 30);
  assert.equal(win.durationMinutes, 90);
  assert.equal(win.endMinutes, 16 * 60);
});

test('snapMinutesTo15 and snapDurationTo15 snap cleanly to 15-minute increments', () => {
  assert.equal(snapMinutesTo15(52), 45);
  assert.equal(snapMinutesTo15(53), 60);
  assert.equal(snapMinutesTo15(-10), 0);
  assert.equal(snapMinutesTo15(2000), 1425);

  assert.equal(snapDurationTo15(5), 15);
  assert.equal(snapDurationTo15(38), 45);
  assert.equal(snapDurationTo15(90), 90);

  assert.equal(buildScheduledStartIso('2026-10-05', 525), '2026-10-05T08:45:00.000Z');
});

test('formatMinutesLabel and formatTimeRange support 12h and 24h formats', () => {
  assert.equal(formatMinutesLabel(0, '12h'), '12:00 AM');
  assert.equal(formatMinutesLabel(13 * 60 + 15, '12h'), '1:15 PM');
  assert.equal(formatMinutesLabel(13 * 60 + 15, '24h'), '13:15');
  assert.equal(formatTimeRange(9 * 60, 75, '12h'), '9:00 AM – 10:15 AM');
  assert.equal(formatTimeRange(9 * 60, 75, '24h'), '09:00 – 10:15');
});

test('assignOverlapLanes stacks overlapping clusters without shrinking non-overlapping slots', () => {
  const t1 = makeTask({ id: 't1', scheduledStart: '2026-10-05T09:00:00.000Z', durationMinutes: 90 });
  const t2 = makeTask({ id: 't2', scheduledStart: '2026-10-05T09:30:00.000Z', durationMinutes: 60 });
  const t3 = makeTask({ id: 't3', scheduledStart: '2026-10-05T10:30:00.000Z', durationMinutes: 45 }); // touches end of t1/t2 (not overlapping)
  const t4 = makeTask({ id: 't4', scheduledStart: '2026-10-05T14:00:00.000Z', durationMinutes: 60 });

  const entries = [t1, t2, t3, t4].map((t) => ({
    task: t,
    window: getTaskScheduledWindow(t)!,
  }));

  const lanes = assignOverlapLanes(entries);
  const byId = Object.fromEntries(lanes.map((l) => [l.task.id, l]));

  assert.equal(byId.t1.lane, 0);
  assert.equal(byId.t2.lane, 1);
  assert.equal(byId.t1.totalLanes, 2);
  assert.equal(byId.t2.totalLanes, 2);

  // t3 starts exactly at 10:30 when t1 and t2 end -> separate cluster, 1 lane
  assert.equal(byId.t3.lane, 0);
  assert.equal(byId.t3.totalLanes, 1);

  assert.equal(byId.t4.lane, 0);
  assert.equal(byId.t4.totalLanes, 1);
});

test('getTaskChecklistProgress counts checklist, goals, exercises, or canvasFields consistently', () => {
  const withChecklist = makeTask({
    id: 'c1',
    checklist: [
      { id: '1', text: 'A', checked: true },
      { id: '2', text: 'B', checked: false },
    ],
  });
  assert.deepEqual(getTaskChecklistProgress(withChecklist), { done: 1, total: 2 });

  const withExercises = makeTask({
    id: 'c2',
    checklist: [],
    exercises: [
      { id: 'e1', name: 'Squat', completed: true },
      { id: 'e2', name: 'Clean', completed: true },
    ],
  });
  assert.deepEqual(getTaskChecklistProgress(withExercises), { done: 2, total: 2 });
});

test('groupUnscheduledTasks and filterUnscheduledTasks split Overdue, Due soon, No date', () => {
  const tasks = [
    makeTask({ id: 'sched', scheduledStart: '2026-10-05T08:00:00.000Z', dueDate: '2026-10-01' }),
    makeTask({ id: 'ov', scheduledStart: null, dueDate: '2026-10-03', title: 'Overdue Task', categoryId: 'cat-1' }),
    makeTask({ id: 'soon', scheduledStart: null, dueDate: '2026-10-08', title: 'Soon Task', projectId: 'proj-1', status: 'in_progress' }),
    makeTask({ id: 'none', scheduledStart: null, dueDate: null, title: 'Someday Task', categoryId: 'cat-1' }),
  ];

  const grouped = groupUnscheduledTasks(tasks, '2026-10-05');
  assert.deepEqual(grouped.overdue.map((t) => t.id), ['ov']);
  assert.deepEqual(grouped.dueSoon.map((t) => t.id), ['soon']);
  assert.deepEqual(grouped.noDate.map((t) => t.id), ['none']);

  const filteredByProject = filterUnscheduledTasks(tasks, {
    search: '',
    categoryId: 'ALL',
    projectId: 'proj-1',
    status: 'ALL',
  });
  assert.deepEqual(filteredByProject.map((t) => t.id), ['soon']);
});

test('parseQuickAddInput resolves #project-name tags cleanly', () => {
  const projects: Project[] = [
    {
      id: 'p1',
      title: 'Summer Training',
      description: '',
      categoryId: null,
      color: 'Pink',
      icon: 'target',
      status: 'active',
      startDate: null,
      deadline: null,
      parentId: null,
      order: 0,
      notes: [],
    },
    {
      id: 'p2',
      title: 'Scholarship Application',
      description: '',
      categoryId: null,
      color: 'Blue',
      icon: 'folder',
      status: 'active',
      startDate: null,
      deadline: null,
      parentId: null,
      order: 1,
      notes: [],
    },
  ];

  const res = parseQuickAddInput('Draft personal essay #scholarship-application today', projects);
  assert.equal(res.title, 'Draft personal essay today');
  assert.equal(res.projectId, 'p2');
  assert.equal(res.matchedTag, '#scholarship-application');

  const noMatch = parseQuickAddInput('Buy groceries #unknown', projects);
  assert.equal(noMatch.title, 'Buy groceries #unknown');
  assert.equal(noMatch.projectId, null);
});

test('computeFitHourWidth calculates reasonable width inside container bounds', () => {
  assert.equal(computeFitHourWidth(1200, 24), 50);
  assert.equal(computeFitHourWidth(1200, 12), 100);
  assert.equal(computeFitHourWidth(200, 24), 36);
});
