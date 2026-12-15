import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const PACKAGE_NAME = 'oren-finance';

export function packagePublishProblems(pkg: {
  name?: string;
  bin?: Record<string, string>;
}): string[] {
  const problems: string[] = [];
  if (pkg.name !== PACKAGE_NAME) {
    const why =
      pkg.name === 'oren'
        ? 'npm rejects the name oren as too similar to ora and open.'
        : `The published name is ${PACKAGE_NAME}, not "${pkg.name ?? ''}".`;
    problems.push(`${why} Publish as ${PACKAGE_NAME}. The installed command stays oren.`);
  }
  for (const [command, path] of Object.entries(pkg.bin ?? {})) {
    if (path.startsWith('./') || path.startsWith('.\\')) {
      problems.push(
        `npm 11 drops a bin path that starts with ./ (${command}: ${path}). Write dist/main.js.`,
      );
    }
  }
  return problems;
}

export function lockProblems(
  pkg: { name?: string; bin?: Record<string, string> },
  lock: { name?: string; packages?: Record<string, { name?: string; bin?: Record<string, string> }> },
): string[] {
  const published = lock.packages?.[''];
  const problems: string[] = [];
  if (lock.name !== pkg.name || published?.name !== pkg.name) {
    problems.push('package-lock.json name must match package.json, or npm publishes a different package.');
  }
  if (JSON.stringify(published?.bin) !== JSON.stringify(pkg.bin)) {
    problems.push('package-lock.json bin must match package.json. npm 11 ships the lock bin, and drops one written with a leading ./.');
  }
  return problems;
}

/** An npx call whose package starts with oren must be the published name. */
export function npxInvocationProblems(pkgName: string, file: string, text: string): string[] {
  const problems: string[] = [];
  for (const match of text.matchAll(/npx\s+(oren[\w-]*)/g)) {
    if (match[1] !== pkgName) {
      problems.push(`${file}: npx ${match[1]} does not install this package. Use npx ${pkgName}.`);
    }
  }
  return problems;
}

function sourceFiles(root: string): string[] {
  const found: string[] = [];
  const skip = new Set(['node_modules', 'dist', '.git', 'target', '.next', 'coverage']);
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (skip.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx|md|mjs)$/.test(name) && !name.endsWith('.test.ts')) found.push(path);
    }
  };
  walk(root);
  return found;
}

test('the terminal package publishes under the name npm accepts, with a bin npm 11 keeps', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  assert.deepEqual(packagePublishProblems(pkg), []);
  assert.deepEqual(lockProblems(pkg, lock), []);
});

test('every npx invocation uses the published package name', () => {
  const root = new URL('../../..', import.meta.url);
  const problems = sourceFiles(root.pathname).flatMap((file) =>
    npxInvocationProblems(PACKAGE_NAME, file, readFileSync(file, 'utf8')),
  );
  assert.deepEqual(problems, []);
});
