import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('./compose-profiles.sh', import.meta.url).pathname;
const committed = new URL('./services.env', import.meta.url).pathname;

function profiles(file, hostFiles = []) {
  const host = mkdtempSync(join(tmpdir(), 'oren-host-'));
  for (const name of hostFiles) writeFileSync(join(host, name), '');
  return execFileSync('bash', [script, file, host], { encoding: 'utf8' }).trim();
}

test('committed services keep the pre-existing production behaviour', () => {
  // Before services.env, deploy ran notifications always and delegated-trades
  // only when /opt/oren/.env.signer-gate existed.
  assert.equal(profiles(committed), 'notifications');
  assert.equal(profiles(committed, ['.env.signer-gate']), 'notifications,delegated-trades');
});

test('on, off and host modes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oren-services-'));
  const file = join(dir, 'services.env');
  writeFileSync(file, '# comment\nnotifications=off\n\ndelegated-trades=on # inline\n');
  assert.equal(profiles(file), 'delegated-trades');
  writeFileSync(file, 'notifications=off\ndelegated-trades=off\n');
  assert.equal(profiles(file, ['.env.signer-gate']), '');
});

test('rejects malformed lines and host mode without a host file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oren-services-'));
  const file = join(dir, 'services.env');
  writeFileSync(file, 'notifications=maybe\n');
  assert.throws(() => profiles(file));
  writeFileSync(file, 'notifications=host\n');
  assert.throws(() => profiles(file));
});

test('deploy-production derives profiles from services.env', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-production.yml', import.meta.url), 'utf8');
  // Assign, then export: `export X=$(cmd)` would hide a failing script.
  assert.match(workflow, /&& COMPOSE_PROFILES=\\\$\(bash infra\/production\/compose-profiles\.sh\) && export COMPOSE_PROFILES &&/);
  assert.match(workflow, /flock -w 900 9/);
  assert.doesNotMatch(workflow, /if \[ -f \.env\.signer-gate \]/);
});
