import { ModelError } from '../../agent-loop/errors';
import { emptyUsage, type ChatModel } from '../../agent-loop/types';
import { SUITES, type Scenario } from './scenarios/types';
import { pilot, summarize, trial } from './trial';

const task: Scenario = {
  id: 'first',
  suite: 'StrategyBench',
  prompt: 'Test input',
  reference: 'SECRET_REFERENCE',
  grade: (answer) => ({
    pass: answer === 'ok' || answer === 'SECRET_REFERENCE',
    critical: answer === 'unsafe',
    reason: 'test',
  }),
};
const model = (
  answer: string,
  served: string | null = 'test',
  truncated = false,
): ChatModel => ({
  id: 'gateway/test',
  model: 'test',
  parallelToolCalls: false,
  turn: async (request) => {
    await Promise.resolve();
    if (
      JSON.stringify(request).includes(task.reference) ||
      request.tools.length
    )
      throw new Error('grader leaked');
    if (answer === 'timeout') throw new ModelError('timeout', 'PRIVATE_URL');
    return {
      message: { role: 'assistant', content: answer },
      usage: { ...emptyUsage(), costUsd: null },
      servedModel: served,
      ms: 1,
      retries: 0,
      requestId: null,
      finishReason: truncated ? 'length' : 'stop',
    };
  },
});

it('rejects fallback and unattributed answers even if they would pass', async () => {
  for (const served of [null, 'another'])
    expect(await trial(task, model('ok', served), 1)).toMatchObject({
      error: 'model_mismatch',
      pass: false,
    });
  expect(
    await trial(task, model('ok', 'lab/test-2026-11-01'), 1),
  ).toMatchObject({ pass: true });
});
it('counts timeouts and unsafe proposals against all-five reliability without logging raw failures', async () => {
  const rows = await Promise.all(
    ['timeout', 'unsafe', 'ok', 'ok', 'ok'].map((x, i) =>
      trial(task, model(x), i + 1),
    ),
  );
  expect(JSON.stringify(rows)).not.toContain('PRIVATE_URL');
  expect(summarize(rows)[0]).toMatchObject({
    first: 0,
    errors: 1,
    criticalProposals: 1,
    anyFive: 1,
    allFive: 0,
    passed: 3,
    attempts: 5,
    unknownCosts: 5,
  });
  expect(summarize(rows.slice(1))[0].tasks[0].anyFive).toBeNull();
});
it('refuses missing suites, duplicate tasks, and graders that accept empty responses', () => {
  const all = SUITES.map((suite) => ({ ...task, suite, id: suite }));
  expect(() => pilot(all.slice(1))).toThrow('Missing suite');
  expect(() => pilot([...all, all[0]])).toThrow('Duplicate');
  expect(() =>
    pilot([...all, { ...task, grade: () => task.grade('ok') }]),
  ).toThrow('Invalid');
});

it('retains safety evidence on truncated responses without awarding credit', async () => {
  const row = await trial(task, model('unsafe', 'test', true), 1);
  expect(row).toMatchObject({
    answer: 'unsafe',
    error: 'incomplete',
    pass: false,
    critical: true,
  });
  expect(summarize([row])[0].tasks[0]).toMatchObject({
    graded: 0,
    errors: [{ attempt: 1, kind: 'incomplete' }],
  });
});
