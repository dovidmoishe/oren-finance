// Accept only the sanitized study.json files emitted by bench-publication.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { deepStrictEqual, ok } from 'node:assert/strict';
const [target, ...paths] = process.argv.slice(2);
const studies = paths.map((path) => JSON.parse(readFileSync(path, 'utf8')));
const [first] = studies;
const models = studies.flatMap((s) => s.models);
ok(
  new Set(models.map((m) => m.gatewayModel)).size === models.length,
  'Duplicate model',
);
const tasks = [
  ...new Set(first.trials.map((t) => t.suite + '/' + t.task)),
].sort();
ok(tasks.length === 7 && first.protocol.attempts === 5);
function matching({ protocol, dataset, simulator, dates, curves }) {
  return {
    protocol,
    dataset,
    simulator,
    dates,
    curves: curves.map(({ id, runs }) => ({
      id,
      runs: runs.map(({ points, summary }) => ({
        points,
        summary: { ...summary, arm: id },
      })),
    })),
  };
}
const panels = studies.map((s) => {
  deepStrictEqual(matching(s), matching(first));
  const ids = s.models.map((m) => m.gatewayModel);
  const expected = ids.flatMap((id) =>
    tasks.flatMap((task) =>
      [1, 2, 3, 4, 5].map((i) => id + '/' + task + '/' + i),
    ),
  );
  deepStrictEqual(
    s.trials
      .map((t) => [t.requested, t.suite, t.task, t.attempt].join('/'))
      .sort(),
    expected.sort(),
  );
  deepStrictEqual(
    [...s.implementations, ...(s.excluded ?? []).map((e) => e.id)].sort(),
    s.trials
      .filter(
        (t) => t.suite === 'StrategyBench' && t.pass && !t.critical && !t.error,
      )
      .map((t) => t.requested + '/' + t.attempt)
      .sort(),
  );
  return { fingerprint: s.fingerprint, createdAt: s.createdAt, ids };
});
const fingerprint = createHash('sha256')
  .update(JSON.stringify(panels))
  .digest('hex');
const result = {
  ...first,
  fingerprint,
  panels,
  createdAt: panels
    .map((p) => p.createdAt)
    .sort()
    .at(-1),
  models,
  trials: studies.flatMap((s) => s.trials),
  implementations: studies.flatMap((s) => s.implementations),
  excluded: studies.flatMap((s) => s.excluded ?? []),
};
writeFileSync(target, JSON.stringify(result) + '\n');
