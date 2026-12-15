import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CONNECTION_TTL_RULE,
  offendingConnectionFiles,
} from './connection-ttl';

describe('chat connection lifetime', () => {
  const dir = __dirname;

  it('is TRADE_CONNECTION_TTL_MS everywhere, not a handwritten week', () => {
    const duration = readFileSync(join(dir, 'grant-duration.ts'), 'utf8');
    expect(duration).toContain('export const TRADE_CONNECTION_TTL_MS');
    const offenders = offendingConnectionFiles(dir).map(
      (file) => `${file}: ${CONNECTION_TTL_RULE}`,
    );
    expect(offenders).toEqual([]);
  });
});
