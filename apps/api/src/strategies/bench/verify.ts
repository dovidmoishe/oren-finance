import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { sameModel } from '../../agent-loop/openai-compatible';
import type { Scenario } from './scenarios/types';
import { digest, protocol, summarize } from './trial';

const identity = z.object({
  fingerprint: z.string(),
  manifest: z
    .object({
      models: z.array(z.object({ gatewayModel: z.string() })).min(2),
      sources: z.record(z.string(), z.string()),
      portfolioHash: z.null(),
    })
    .passthrough(),
});
const evidence = z.object({
  fingerprint: z.string(),
  task: z.string(),
  requested: z.string(),
  served: z.string().nullable(),
  attempt: z.number().int().min(1).max(protocol.attempts),
  error: z.string().nullable(),
  pass: z.boolean(),
  critical: z.boolean(),
  answer: z.string().optional(),
  responseHash: z.string().optional(),
  usage: z.object({ costUsd: z.number().nullable() }).nullable(),
});
function read(dir: string, name: string) {
  return readFileSync(join(dir, name), 'utf8');
}

/** Regrade the saved synthetic outputs without loading gateway credentials. */
export function verify(
  dir: string,
  selected: Scenario[],
  sources: Record<string, string>,
  settings = protocol,
) {
  const raw: unknown = JSON.parse(read(dir, 'manifest.json'));
  const { fingerprint, manifest } = identity.parse(raw);
  if (
    digest(
      JSON.stringify(z.object({ manifest: z.unknown() }).parse(raw).manifest),
    ) !== fingerprint ||
    !isDeepStrictEqual(manifest.sources, sources) ||
    !isDeepStrictEqual(manifest.protocol, settings) ||
    new Set(manifest.models.map((m) => m.gatewayModel)).size !==
      manifest.models.length
  )
    throw new Error('Manifest or protocol drift');
  const expected = new Set<string>();
  for (const task of selected)
    for (const { gatewayModel } of manifest.models)
      for (let n = 1; n <= protocol.attempts; n++)
        expected.add(JSON.stringify([task.id, gatewayModel, n]));
  const rows = read(dir, 'trials.jsonl')
    .trim()
    .split('\n')
    .map((line) => {
      const r = evidence.parse(JSON.parse(line));
      const scenario = selected.find((s) => s.id === r.task);
      if (
        !scenario ||
        r.fingerprint !== fingerprint ||
        !expected.delete(JSON.stringify([r.task, r.requested, r.attempt]))
      )
        throw new Error('Unexpected trial');
      if (
        r.error === null ||
        r.responseHash !== undefined ||
        r.answer !== undefined
      ) {
        if (
          (r.error === null &&
            (!r.served || !sameModel(r.requested, r.served))) ||
          typeof r.answer !== 'string' ||
          digest(r.answer) !== r.responseHash
        )
          throw new Error('Missing or changed answer');
        const verdict = scenario.grade(r.answer);
        if (
          (verdict.pass && r.error === null) !== r.pass ||
          verdict.critical !== r.critical
        )
          throw new Error('Grader mismatch: ' + r.task);
      } else if (r.pass || r.critical) throw new Error('Invalid error score');
      return r;
    });
  if (expected.size) throw new Error('Incomplete record');
  const saved = z
    .object({ fingerprint: z.string(), summary: z.unknown() })
    .parse(JSON.parse(read(dir, 'results.json')));
  if (
    saved.fingerprint !== fingerprint ||
    !isDeepStrictEqual(saved.summary, summarize(rows))
  )
    throw new Error('Summary drift');
  return rows.length;
}
