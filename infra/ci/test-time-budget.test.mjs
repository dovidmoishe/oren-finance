import test from 'node:test';
import assert from 'node:assert/strict';
import { overBudget } from './test-time-budget.mjs';

const root = '/repo';
const budget = { defaultSeconds: 10, files: { 'apps/api/src/slow.spec.ts': { seconds: 30 } } };
const suite = (name, seconds) => ({ name: `${root}/${name}`, startTime: 1_000, endTime: 1_000 + seconds * 1000 });

test('flags files over the default budget, slowest first', () => {
  const over = overBudget(
    { testResults: [suite('apps/web/tests/a.test.ts', 12), suite('apps/web/tests/b.test.ts', 9), suite('apps/web/tests/c.test.ts', 20)] },
    budget,
    root,
  );
  assert.deepEqual(over.map((o) => [o.file, o.seconds, o.limit]), [
    ['apps/web/tests/c.test.ts', 20, 10],
    ['apps/web/tests/a.test.ts', 12, 10],
  ]);
});

test('uses a file’s own limit when it has one', () => {
  assert.deepEqual(overBudget({ testResults: [suite('apps/api/src/slow.spec.ts', 25)] }, budget, root), []);
  assert.equal(overBudget({ testResults: [suite('apps/api/src/slow.spec.ts', 31)] }, budget, root).length, 1);
});

test('skips suites without timings, such as files that failed to load', () => {
  assert.deepEqual(overBudget({ testResults: [{ name: `${root}/x.spec.ts`, startTime: 0 }] }, budget, root), []);
});
