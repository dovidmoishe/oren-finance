import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { join } from 'node:path';
import type { StoredOAuthClientInformation, StoredOAuthTokens } from '@modelcontextprotocol/client';
import { API_ORIGIN, CONFIG_DIR } from './config.ts';

export interface Credentials {
  api: string;
  client?: StoredOAuthClientInformation;
  /** The callback the client was registered with; token refreshes send it again. */
  redirect?: string;
  tokens?: StoredOAuthTokens;
}

const file = join(CONFIG_DIR, 'credentials.json');

export function loadCredentials(): Credentials {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')) as Credentials;
    return saved.api === API_ORIGIN ? saved : { api: API_ORIGIN };
  } catch {
    return { api: API_ORIGIN };
  }
}

/** Writes the whole file or nothing: another `oren` reading it never sees half a file. */
export function saveCredentials(credentials: Credentials): void {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(credentials, null, 2), { mode: 0o600 });
  renameSync(temp, file);
}

const lockFile = join(CONFIG_DIR, 'credentials.lock');

/**
 * Runs `work` while no other `oren` on this machine holds the credentials lock. Refresh tokens
 * rotate, and Oren revokes the sign-in when one is used twice, so only one process refreshes.
 */
export async function withCredentialsLock<T>(work: () => Promise<T>): Promise<T> {
  mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      closeSync(openSync(lockFile, 'wx', 0o600));
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      // A lock older than 30 seconds was left by a process that died mid-refresh.
      const age = Date.now() - (statSafe(lockFile) ?? Date.now());
      if (age > 30_000) rmSync(lockFile, { force: true });
      else if (Date.now() > deadline) throw new Error('Another oren is signing in. Try again in a moment.');
      else await sleep(100);
    }
  }
  try {
    return await work();
  } finally {
    rmSync(lockFile, { force: true });
  }
}

function statSafe(path: string): number | undefined {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return undefined;
  }
}

export function clearCredentials(): void {
  rmSync(file, { force: true });
}
