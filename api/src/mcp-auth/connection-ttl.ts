import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const CONNECTION_TTL_RULE =
  'Use TRADE_CONNECTION_TTL_MS from grant-duration.ts. A handwritten 7-day connection limit drifts from trade consent.';

const HANDWRITTEN_WEEK = /7\s*\*\s*24\s*\*\s*60\s*\*\s*60|7\s*\*\s*DAY_MS/;

export function handwrittenConnectionWeek(source: string): boolean {
  return HANDWRITTEN_WEEK.test(source);
}

/** MCP auth files that still spell the connection lifetime instead of importing it. */
export function offendingConnectionFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && name !== 'grant-duration.ts')
    .filter((name) =>
      handwrittenConnectionWeek(readFileSync(join(dir, name), 'utf8')),
    )
    .sort();
}
