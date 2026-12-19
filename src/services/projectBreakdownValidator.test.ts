import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AI_BREAKDOWN_SUBPROJECTS,
  MAX_AI_BREAKDOWN_TASKS,
  validateAiBreakdownOutput,
} from './projectBreakdownValidator.js';

test('validateAiBreakdownOutput accepts valid JSON and sanitizes/clamps fields', () => {
  const res = validateAiBreakdownOutput(
    JSON.stringify({
      subProjects: [
        { title: '<b>Week 1</b> Basics', deadline: '2026-12-24' },
        { title: 'Final Sprint', deadline: null },
      ],
      tasks: [
        {
          title: 'Sprint Starts & Drills',
          subProjectIndex: 0,
          durationMinutes: 45,
          categoryKind: 'training',
          maliciousExtraProp: 'should-be-dropped',
        },
        {
          title: 'Recovery Walk',
          subProjectIndex: null,
          durationMinutes: 9999,
          categoryKind: 'unknown-kind',
        },
      ],
    }),
    'studying'
  );

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.deepEqual(res.data.subProjects, [
      { title: 'Week 1 Basics', deadline: '2026-12-24' },
      { title: 'Final Sprint', deadline: null },
    ]);
    assert.equal(res.data.tasks.length, 2);
    assert.equal(res.data.tasks[0].title, 'Sprint Starts & Drills');
    assert.equal((res.data.tasks[0] as any).maliciousExtraProp, undefined);
    assert.equal(res.data.tasks[1].durationMinutes, 480);
    assert.equal(res.data.tasks[1].categoryKind, 'studying');
  }
});

test('validateAiBreakdownOutput rejects malformed JSON, invalid deadlines, and out-of-range indices', () => {
  const badJson = validateAiBreakdownOutput('{not json');
  assert.equal(badJson.ok, false);

  const badDeadline = validateAiBreakdownOutput({
    subProjects: [{ title: 'Phase 1', deadline: 'next Friday' }],
    tasks: [],
  });
  assert.equal(badDeadline.ok, false);

  const badIndex = validateAiBreakdownOutput({
    subProjects: [{ title: 'Phase 1', deadline: null }],
    tasks: [{ title: 'Do work', subProjectIndex: 3, durationMinutes: 30 }],
  });
  assert.equal(badIndex.ok, false);

  const emptyOutput = validateAiBreakdownOutput({ subProjects: [], tasks: [] });
  assert.equal(emptyOutput.ok, false);
});

test('validateAiBreakdownOutput enforces max caps on subProjects and tasks', () => {
  const subProjects = Array.from({ length: 20 }, (_, i) => ({
    title: `Milestone ${i + 1}`,
    deadline: null,
  }));
  const tasks = Array.from({ length: 50 }, (_, i) => ({
    title: `Task ${i + 1}`,
    subProjectIndex: i % MAX_AI_BREAKDOWN_SUBPROJECTS,
    durationMinutes: 30,
  }));
  const res = validateAiBreakdownOutput({ subProjects, tasks });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.subProjects.length, MAX_AI_BREAKDOWN_SUBPROJECTS);
    assert.equal(res.data.tasks.length, MAX_AI_BREAKDOWN_TASKS);
  }
});
