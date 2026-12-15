import { publishedCurves } from './publication';
import { scenarios, disposeScenarioSandbox } from '../bench/scenarios';
import { digest } from '../bench/trial';
import { candidates, evaluateCandidates } from './challengers';

const models = ['one', 'two'];
const failed = models.flatMap((requested) =>
  Array.from({ length: 5 }, (_, i) => ({
    task: 'strategy.capped_momentum',
    requested,
    attempt: i + 1,
    served: null,
    pass: false,
    critical: false,
    error: 'timeout',
    fingerprint: 'fixed',
  })),
);
afterAll(disposeScenarioSandbox);
it('prevents cherry-picking trials or replaying changed model output', () => {
  expect(() => candidates(failed.slice(1), 'fixed', models)).toThrow('Missing');
  expect(() => candidates([...failed, failed[0]], 'fixed', models)).toThrow(
    'duplicate',
  );
  expect(() =>
    candidates(
      [
        {
          ...failed[0],
          served: 'one',
          error: null,
          answer: 'edited',
          responseHash: digest('original'),
        },
        ...failed.slice(1),
      ],
      'fixed',
      models,
    ),
  ).toThrow('changed answer');
});
it('keeps incomplete attempts without inventing returns and reconciles eligible code on both windows under both costs', async () => {
  const s = (await scenarios()).find(
    (x) => x.id === 'strategy.capped_momentum',
  );
  if (!s) throw new Error('Missing calibration task');
  const rows = candidates(
    [
      {
        ...failed[0],
        served: 'one',
        error: null,
        pass: true,
        answer: s.reference,
        responseHash: digest(s.reference),
      },
      ...failed.slice(1),
    ],
    'fixed',
    models,
  );
  const { attempts } = await evaluateCandidates(rows);
  expect(
    attempts.filter((a) => a.runs.length === 0 && a.status === 'timeout'),
  ).toHaveLength(9);
  expect(
    attempts[0].runs.map((r) => [
      r.result.window,
      r.result.scenario,
      r.result.reconciled,
    ]),
  ).toEqual(
    ['dev', 'holdout'].flatMap((w) =>
      ['base', 'stress_2x'].map((c) => [w, c, { cash: true, shares: true }]),
    ),
  );
});

it('keeps the third provider in a matched run and detects an omitted attempt', () => {
  const ids = [...models, 'third'];
  const rows = [
    ...failed,
    ...failed.slice(0, 5).map((r) => ({ ...r, requested: 'third' })),
  ];
  expect(
    candidates(rows, 'fixed', ids).filter((r) => r.requested === 'third'),
  ).toHaveLength(5);
  expect(() => candidates(rows.slice(0, -1), 'fixed', ids)).toThrow('Missing');
  expect(() => candidates(rows, 'fixed', ['one', 'two', 'two'])).toThrow(
    'distinct',
  );
});

it('publishes baseline-only panels but rejects conflicting survivor ledgers', () => {
  const curve = (id: string) => ({
    id,
    runs: [{ summary: { ledgerSha256: id } }],
  });
  const references = ['rules', 'index', 'equal', 'cash'].map(curve);
  expect(publishedCurves(references)).toEqual({
    curves: references,
    implementations: [],
  });
  expect(() =>
    publishedCurves([...references, curve('one'), curve('two')]),
  ).toThrow('No common ledger');
});
