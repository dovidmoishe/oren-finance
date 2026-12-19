import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openChangelogPull} from './changelog-pull.mjs';
import {CHANGELOG_DIR} from './changelog-entry.mjs';

const body = '## Agents get portraits\n\nEach agent has a portrait.\n\n### Added\n\n- Portraits\n';

function fixture({existing = [], openPulls = [], branchExists = false, release = {}} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'changelog-'));
  mkdirSync(join(root, CHANGELOG_DIR), {recursive: true});
  for (const entry of existing) writeFileSync(join(root, CHANGELOG_DIR, `${entry.slug}.json`), JSON.stringify(entry));
  const calls = [];
  const record = (name, result = {}) => async args => { calls.push([name, args]); return {data: result}; };
  const github = {rest: {
    repos: {
      getReleaseByTag: async () => ({data: {draft: false, prerelease: false, published_at: '2026-12-18T10:00:00Z', body, html_url: 'https://x/v0.2.0', ...release}}),
      createOrUpdateFileContents: record('write'),
    },
    git: {
      getRef: async () => ({data: {object: {sha: 'master-sha'}}}),
      createRef: async args => { calls.push(['createRef', args]); if (branchExists) throw Object.assign(Error('exists'), {status: 422}); return {data: {}}; },
      updateRef: record('updateRef'),
    },
    pulls: {list: async () => ({data: openPulls}), create: record('create', {html_url: 'https://x/pull/9'}), update: record('update', {html_url: 'https://x/pull/7'})},
  }};
  const notices = [];
  const summary = {addHeading() { return this; }, addLink() { return this; }, write: async () => {}};
  return {root, calls, notices, run: tag => openChangelogPull({github, context: {repo: {owner: 'o', repo: 'r'}}, core: {summary, notice: m => notices.push(m)}, tag, root})};
}

test('a published release opens one pull request adding its entry on a fresh branch', async () => {
  const f = fixture();
  const result = await f.run('v0.2.0');
  const write = f.calls.find(([name]) => name === 'write')[1];
  assert.equal(write.path, `${CHANGELOG_DIR}/oren-0-2-0.json`);
  assert.equal(write.branch, 'changelog/oren-0-2-0');
  const entry = JSON.parse(Buffer.from(write.content, 'base64').toString());
  assert.equal(entry.title, 'Agents get portraits');
  // The site treats the source repository as private, so readers never get a GitHub link.
  assert.doesNotMatch(JSON.stringify(entry), /https:\/\/x\/v0\.2\.0/);
  assert.equal(f.calls.filter(([name]) => name === 'create').length, 1);
  assert.equal(result.url, 'https://x/pull/9');
});

test('a re-run resets the branch to master and updates the open pull request instead of opening another', async () => {
  const f = fixture({branchExists: true, openPulls: [{number: 7}]});
  await f.run('v0.2.0');
  assert.deepEqual(f.calls.find(([name]) => name === 'updateRef')[1], {owner: 'o', repo: 'r', ref: 'heads/changelog/oren-0-2-0', sha: 'master-sha', force: true});
  assert.equal(f.calls.filter(([name]) => name === 'create').length, 0);
  assert.equal(f.calls.find(([name]) => name === 'update')[1].pull_number, 7);
});

test('releases already in the changelog, prereleases and non-app tags change nothing', async () => {
  for (const [tag, options] of [
    ['v0.2.0', {existing: [{slug: 'oren-0-2-0', date: '2026-12-18', release: '0.2.0'}]}],
    ['v0.2.0', {release: {prerelease: true}}],
    ['android-2', {}],
  ]) {
    const f = fixture(options);
    assert.equal(await f.run(tag), null);
    assert.equal(f.calls.length, 0, tag);
  }
});
