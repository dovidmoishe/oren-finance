import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const entry = fileURLToPath(new URL('./main.ts', import.meta.url));
const packageJson = new URL('../package.json', import.meta.url);

function runCli(arg: string, fetchMock = '() => { throw new Error("Unexpected fetch"); }') {
  const preload = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = ${fetchMock}`);
  return spawnSync(process.execPath, ['--import', preload, entry, arg], {
    encoding: 'utf8',
    timeout: 10_000,
  });
}

for (const flag of ['--version', '-v']) {
  test(`${flag} prints the package version without fetching`, () => {
    const { version } = JSON.parse(readFileSync(packageJson, 'utf8'));
    const result = runCli(flag);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `${version}\n`);
  });
}

test('--help lists the version flags', () => {
  const result = runCli('--help');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /--version.*-v/);
});

test('an unknown stock query reports no matches and exits 1', () => {
  const result = runCli('NOTASTOCK', `(url) => {
    if (new URL(url).searchParams.get('q') !== 'NOTASTOCK') {
      throw new Error('Unexpected stock query');
    }
    return Response.json([]);
  }`);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'No stock matches “NOTASTOCK”.\n');
});
