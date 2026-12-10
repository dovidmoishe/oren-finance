import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { VERSION } from './version.ts';

const cli = fileURLToPath(new URL('..', import.meta.url));
const entry = join(cli, 'dist/main.js');
const { name, version } = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8'));

function runCli(
  args: string[],
  fetchMock = '() => { throw new Error("Unexpected fetch"); }',
  { bin = entry, env = process.env } = {},
) {
  const preload = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = ${fetchMock}`);
  return spawnSync(process.execPath, ['--import', preload, bin, ...args], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 10_000,
  });
}

test('the checked-in version matches package.json', () => {
  assert.equal(VERSION, version);
});

for (const args of [['--version'], ['-v'], ['nvda', '--version'], ['--version', 'ask']]) {
  test(`oren ${args.join(' ')} prints the package version without fetching`, () => {
    const result = runCli(args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, `${version}\n`);
  });
}

for (const args of [['--help'], ['nvda', '--help'], ['nvda', '-h'], ['help']]) {
  test(`oren ${args.join(' ')} prints help without fetching`, () => {
    const result = runCli(args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /--version.*-v/);
  });
}

for (const args of [['NOTASTOCK'], ['NOTASTOCK', '--', '-v']]) {
  test(`oren ${args.join(' ')} reports no matches and exits 1`, () => {
    const result = runCli(args, `(url) => {
      if (new URL(url).searchParams.get('q') !== 'NOTASTOCK') {
        throw new Error('Unexpected stock query');
      }
      return Response.json([]);
    }`);
    assert.equal(result.status, 1);
    assert.equal(result.stderr, 'No stock matches “NOTASTOCK”.\n');
  });
}

for (const [command, ...question] of [
  ['ask', 'what', 'does', '-v', 'do'],
  ['ask', '-h'],
  ['chat', 'explain', '-v'],
  ['ask', '--', 'what', 'is', '-v'],
]) {
  test(`oren ${[command, ...question].join(' ')} sends the original question to chat`, (t) => {
    const configDir = mkdtempSync(join(tmpdir(), 'oren-cli-test-'));
    t.after(() => rmSync(configDir, { recursive: true, force: true }));
    const api = 'https://api.oren.finance';
    writeFileSync(join(configDir, 'credentials.json'), JSON.stringify({
      api,
      tokens: { access_token: 'test-token' },
    }));
    const result = runCli([command, ...question], `(url, init) => {
      console.error('FETCH ' + url);
      console.error('QUESTION ' + JSON.parse(init.body).message);
      return new Response('', { headers: { 'content-type': 'text/event-stream' } });
    }`, { env: { ...process.env, OREN_API: api, OREN_CONFIG_DIR: configDir } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, `FETCH ${api}/mcp/agent\nQUESTION ${question.join(' ')}\n`);
    assert.equal(result.stdout.includes(version), false, result.stdout);
    assert.doesNotMatch(result.stdout, /oren — your stocks in the terminal/);
  });
}

test('the packed npm bin prints the package version', (t) => {
  const dependencies = join(cli, 'node_modules');
  const temp = mkdtempSync(join(dependencies, '.oren-pack-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  execFileSync('npm', ['pack', '--offline', '--ignore-scripts', '--pack-destination', temp], {
    cwd: cli,
    env: { ...process.env, npm_config_cache: join(temp, 'cache') },
    stdio: 'pipe',
    timeout: 10_000,
  });
  execFileSync('tar', ['-xzf', join(temp, `${name}-${version}.tgz`), '-C', temp], { timeout: 10_000 });
  const packed = join(temp, 'package');
  symlinkSync(dependencies, join(packed, 'node_modules'), 'dir');
  const manifest: unknown = JSON.parse(readFileSync(join(packed, 'package.json'), 'utf8'));
  assert.ok(manifest && typeof manifest === 'object' && 'version' in manifest && 'bin' in manifest);
  assert.equal(manifest.version, version);
  const { bin } = manifest;
  assert.ok(bin && typeof bin === 'object' && 'oren' in bin && typeof bin.oren === 'string');

  const result = runCli(['--version'], undefined, { bin: join(packed, bin.oren) });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `${version}\n`);
});
