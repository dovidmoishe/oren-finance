import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const script = new URL('./cleanup-images.sh', import.meta.url).pathname;
const api = 'ghcr.io/acme/oren-api';
const app = 'ghcr.io/acme/oren-app';
const id = (n) => `sha256:${String(n).padStart(2, '0').repeat(32)}`;
const digest = (n) => `sha256:${String(n).padStart(2, 'f').repeat(32)}`;
const created = (day) => `2026-11-${String(day).padStart(2, '0')}T10:00:00.123456789Z`;
const neverTagged = '0001-01-01T00:00:00Z';

// Now, written the way a daemon in a +02:00 time zone reports LastTagTime.
function justTagged() {
  const local = new Date(Date.now() + 2 * 3600 * 1000).toISOString().replace('Z', '');
  return `${local}+02:00`;
}

// API images 1..10 by age; 6..10 are the newest five. Of the rest:
// 1 is named by a recent release record, 2 runs in a stopped preview container,
// 3 is only in an old release record, 4 was pulled a moment ago, 5 has two tags.
function fixture() {
  const images = [];
  const facts = [];
  for (let n = 1; n <= 10; n += 1) {
    const tags = n === 3 ? [] : n === 5 ? ['old5', 'pr-12-five'] : [`sha${n}`];
    if (tags.length === 0) images.push([api, '<none>', digest(n), id(n)]);
    for (const tag of tags) images.push([api, tag, digest(n), id(n)]);
    facts.push([id(n), created(n), n === 4 ? justTagged() : neverTagged, String(n * 1048576)]);
  }
  for (let n = 21; n <= 23; n += 1) {
    images.push([app, `sha${n}`, digest(n), id(n)]);
    facts.push([id(n), created(n - 20), neverTagged, '1000']);
  }
  // Not Oren release repositories: never removed, however old.
  images.push(['postgres', '16.10-alpine', digest(40), id(40)]);
  images.push(['ghcr.io/acme/oren-api-cache', 'x', digest(41), id(41)]);
  facts.push([id(40), created(1), neverTagged, '1'], [id(41), created(1), neverTagged, '1']);
  return { images, facts };
}

function run({ env = {}, fail = '', root = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oren-cleanup-'));
  const bin = path.join(dir, 'bin');
  const oren = path.join(dir, 'oren');
  const releases = path.join(oren, 'releases');
  fs.mkdirSync(bin);
  fs.mkdirSync(releases, { recursive: true });
  const { images, facts } = fixture();
  fs.writeFileSync(path.join(dir, 'images.tsv'), images.map((row) => row.join('\t')).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'facts.tsv'), facts.map((row) => row.join('\t')).join('\n') + '\n');
  // ref -> image id, for `docker image inspect <ref>`.
  const refs = images.flatMap(([repo, tag, dig, image]) =>
    [`${repo}@${dig}\t${image}`, ...(tag === '<none>' ? [] : [`${repo}:${tag}\t${image}`])]);
  fs.writeFileSync(path.join(dir, 'refs.tsv'), refs.join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'containers'), 'c-postgres\nc-preview\n');
  fs.writeFileSync(path.join(dir, 'container-images'), `${id(40)}\n${id(2)}\n`);

  // Release records, oldest first. Only the newest three protect images.
  const records = [
    [`${'3'.repeat(40)}.env`, `OREN_API_IMAGE=${api}@${digest(3)}\nOREN_APP_IMAGE=${app}@${digest(21)}\n`],
    [`${'1'.repeat(40)}.env`, `OREN_API_IMAGE=${api}@${digest(1)}\nOREN_APP_IMAGE=${app}@${digest(21)}\n`],
    [`${'9'.repeat(40)}.env`, `OREN_API_IMAGE=${api}@${digest(9)}\nOREN_APP_IMAGE=${app}@${digest(22)}\n`],
    [`${'a'.repeat(40)}.env`, `OREN_API_IMAGE=${api}@${digest(10)}\nOREN_APP_IMAGE=${app}@${digest(23)}\n`],
  ];
  records.forEach(([name, body], index) => {
    const file = path.join(releases, name);
    fs.writeFileSync(file, body);
    const at = new Date(Date.UTC(2026, 10, 1 + index));
    fs.utimesSync(file, at, at);
  });
  fs.writeFileSync(path.join(oren, '.release.env'), `GHCR_OWNER=acme\nIMAGE_TAG=${'a'.repeat(40)}\n`);

  fs.writeFileSync(path.join(bin, 'docker'), `#!/usr/bin/env bash
echo "docker $*" >> "$MOCK_LOG"
[[ "$MOCK_FAIL" == all ]] && { echo 'Cannot connect to the Docker daemon' >&2; exit 1; }
case "$1 $2" in
  'image ls')
    if [[ "$*" == *--digests* ]]; then cat "$MOCK_DIR/images.tsv"; fi ;;
  'image inspect')
    shift 2
    if [[ "$2" == *LastTagTime* ]]; then
      shift 2
      for image in "$@"; do grep "^$image	" "$MOCK_DIR/facts.tsv" || exit 1; done
    else
      awk -F'\\t' -v ref="$3" '$1 == ref { print $2; found = 1 } END { exit !found }' "$MOCK_DIR/refs.tsv"
    fi ;;
  'ps -a')
    [[ "$MOCK_FAIL" == ps ]] && exit 1
    cat "$MOCK_DIR/containers" ;;
  'container inspect') cat "$MOCK_DIR/container-images" ;;
  'image rm')
    [[ "$3" == "$MOCK_RM_FAIL" ]] && { echo 'conflict' >&2; exit 1; }
    exit 0 ;;
  *) exit 0 ;;
esac
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'journalctl'), '#!/usr/bin/env bash\necho "journalctl $*" >> "$MOCK_LOG"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'flock'), '#!/usr/bin/env bash\necho "flock $*" >> "$MOCK_LOG"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'id'), `#!/usr/bin/env bash\necho ${root ? 0 : 1000}\n`, { mode: 0o755 });
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(log, '');

  const result = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      MOCK_DIR: dir,
      MOCK_LOG: log,
      MOCK_FAIL: fail,
      OREN_ROOT: oren,
      DF_PATH: dir,
      ...env,
    },
  });
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  const removed = calls.filter((call) => call.startsWith('docker image rm ')).map((call) => call.slice(16));
  return { ...result, calls, removed };
}

function assertNeverDestructive(calls) {
  for (const call of calls) {
    assert.doesNotMatch(call, /volume|system prune|container rm|docker rm |\bstop\b|\bkill\b|compose|--force/, call);
  }
}

test('keeps the newest tags, in-use, released and just-pulled images; removes the rest', () => {
  const { status, removed, calls, stdout } = run();
  assert.equal(status, 0);
  assert.deepEqual(removed.sort(), [`${api}:old5`, `${api}:pr-12-five`, `${api}@${digest(3)}`].sort());
  assert.ok(calls.includes('docker builder prune -f --filter until=168h'));
  assert.ok(calls.includes('docker image prune -f'), 'prunes dangling images only');
  assert.ok(calls.includes('journalctl --vacuum-size=500M'));
  assert.ok(calls.some((call) => call.startsWith('flock -n 9')), 'takes the lock');
  assert.match(stdout, /disk \(before\)/);
  assert.match(stdout, /disk \(after\)/);
  assert.match(stdout, /freed about -?\d+ MiB/);
  assert.match(stdout, /removed ghcr\.io\/acme\/oren-api:old5/);
  assertNeverDestructive(calls);
});

test('KEEP_TAGS changes how many newest images stay per repository', () => {
  const { status, removed } = run({ env: { KEEP_TAGS: '2' } });
  assert.equal(status, 0);
  // oren-app 21 is the oldest of three but recent releases still name it.
  assert.ok(!removed.includes(`${app}:sha21`));
  for (const n of [6, 7, 8]) assert.ok(removed.includes(`${api}:sha${n}`), `sha${n}`);
  for (const n of [1, 2, 4, 9, 10]) assert.ok(!removed.includes(`${api}:sha${n}`), `sha${n}`);
});

test('never touches non-Oren images', () => {
  const { removed } = run({ env: { KEEP_TAGS: '1', GRACE_MINUTES: '0' } });
  assert.ok(removed.length > 0);
  for (const ref of removed) assert.match(ref, /^ghcr\.io\/acme\/oren-(api|app)[:@]/);
});

test('DRY_RUN=1 reports and removes nothing', () => {
  const { status, calls, removed, stdout } = run({ env: { DRY_RUN: '1' } });
  assert.equal(status, 0);
  assert.deepEqual(removed, []);
  assert.ok(!calls.some((call) => /prune|journalctl --vacuum/.test(call)), calls.join('\n'));
  assert.match(stdout, /would remove ghcr\.io\/acme\/oren-api:old5/);
  assert.match(stdout, /would remove ghcr\.io\/acme\/oren-api@sha256:f3/);
});

test('removes nothing when containers cannot be listed', () => {
  const { status, removed, stdout } = run({ fail: 'ps' });
  assert.equal(status, 0);
  assert.deepEqual(removed, []);
  assert.match(stdout, /cannot list containers/);
});

test('exits 0 and removes nothing when docker fails', () => {
  const { status, removed, calls } = run({ fail: 'all' });
  assert.equal(status, 0);
  assert.deepEqual(removed, []);
  assertNeverDestructive(calls);
});

test('a failed removal is logged and the run continues', () => {
  const { status, removed, stdout } = run({ env: { MOCK_RM_FAIL: `${api}:old5` } });
  assert.equal(status, 0);
  assert.equal(removed.length, 3);
  assert.match(stdout, /could not remove ghcr\.io\/acme\/oren-api:old5/);
  assert.match(stdout, /removed 2 image references, 1 failed/);
});

test('skips the journal when not root', () => {
  const { status, calls, stdout } = run({ root: false });
  assert.equal(status, 0);
  assert.ok(!calls.some((call) => call.startsWith('journalctl')));
  assert.match(stdout, /not root; skipping journal vacuum/);
});

test('invalid KEEP_TAGS falls back to 5', () => {
  const { status, removed } = run({ env: { KEEP_TAGS: 'zero' } });
  assert.equal(status, 0);
  assert.equal(removed.length, 3);
});

const workflow = fs.readFileSync(new URL('../../.github/workflows/deploy-production.yml', import.meta.url), 'utf8');

test('production deploy runs cleanup last, after the release is recorded, without blocking', () => {
  const record = workflow.indexOf('- name: Record running production image digests');
  const cleanup = workflow.indexOf('- name: Remove old images');
  const release = workflow.indexOf('\n  release:');
  assert.ok(record > 0 && cleanup > record && cleanup < release);
  const step = workflow.slice(cleanup, release);
  assert.match(step, /continue-on-error: true/);
  assert.match(step, /StrictHostKeyChecking=yes/);
  assert.match(step, /bash \/opt\/oren\/infra\/production\/cleanup-images\.sh/);
  // The script reaches the VPS through the infra/ tar copy.
  assert.match(workflow, /tar -cf - deploy\.yml Caddyfile infra \|/);
});

test('the daily timer runs the shipped script and bootstrap installs it', () => {
  const service = fs.readFileSync(new URL('./oren-image-cleanup.service', import.meta.url), 'utf8');
  const timer = fs.readFileSync(new URL('./oren-image-cleanup.timer', import.meta.url), 'utf8');
  const bootstrap = fs.readFileSync(new URL('../vps-bootstrap.sh', import.meta.url), 'utf8');
  assert.match(service, /^ExecStart=\/bin\/bash \/opt\/oren\/infra\/production\/cleanup-images\.sh$/m);
  assert.match(service, /^Type=oneshot$/m);
  assert.match(timer, /^OnCalendar=daily$/m);
  assert.match(timer, /^Persistent=true$/m);
  assert.match(timer, /^RandomizedDelaySec=/m);
  assert.match(bootstrap, /production\/install-image-cleanup\.sh/);
});
