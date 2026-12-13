import { closeSync, openSync, unlinkSync, writeFileSync } from 'node:fs';

/** Reserve both possible destinations before starting a paid round. */
export async function saveDesignRound(
  path: string,
  generate: () => Promise<{ body: unknown; failure?: Error }>,
) {
  const aborted = path + '.aborted.json';
  const batch = openSync(path, 'wx', 0o600);
  let evidence: number | undefined;
  let selected: number | undefined;
  try {
    evidence = openSync(aborted, 'wx', 0o600);
    const { body, failure } = await generate();
    selected = failure ? evidence : batch;
    writeFileSync(selected, JSON.stringify(body, null, 2) + '\n');
    if (failure) throw failure;
  } finally {
    closeSync(batch);
    if (evidence !== undefined) closeSync(evidence);
    if (selected !== batch) unlinkSync(path);
    if (evidence !== undefined && selected !== evidence) unlinkSync(aborted);
  }
}
