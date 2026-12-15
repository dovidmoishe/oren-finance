import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  candidates,
  evaluateCandidates,
} from '../src/strategies/bench-replay/challengers';
import { digest } from '../src/strategies/bench/trial';

async function main() {
  const [, , dir, output] = process.argv;
  if (!dir || !output)
    throw new Error(
      'Supply a verified model directory and a new JSON output path',
    );
  const raw: unknown = JSON.parse(
    readFileSync(join(dir, 'manifest.json'), 'utf8'),
  );
  const { fingerprint, manifest } = z
    .object({ fingerprint: z.string(), manifest: z.unknown() })
    .parse(raw);
  if (digest(JSON.stringify(manifest)) !== fingerprint)
    throw new Error('Manifest drift');
  const { models } = z
    .object({ models: z.array(z.object({ gatewayModel: z.string() })) })
    .parse(manifest);
  const lines = readFileSync(join(dir, 'trials.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l): unknown => JSON.parse(l));
  const rows = candidates(
    lines,
    fingerprint,
    models.map((m) => m.gatewayModel),
  );
  const report = await evaluateCandidates(rows);
  writeFileSync(
    output,
    JSON.stringify({ fingerprint, ...report }, null, 2) + '\n',
    { flag: 'wx', mode: 0o600 },
  );
}
void main();
