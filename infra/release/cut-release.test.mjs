import test from 'node:test';
import assert from 'node:assert/strict';
import {cutRelease} from './cut-release.mjs';

const production = 'a'.repeat(40);
const repo = {owner: 'o', repo: 'r'};

function fixture({tags = ['v0.1.0'], releases = [], ancestor = true, statuses = ['success']} = {}) {
  const gitCalls = [];
  const git = args => {
    gitCalls.push(args.join(' '));
    if (args[0] === 'tag') return tags.join('\n');
    if (args[0] === 'merge-base') { if (!ancestor) throw Error('not ancestor'); return ''; }
    if (args[0] === 'log' && args.includes('--first-parent')) return [
      'Merge pull request #10 from o/feat/portraits', 'fix(home): keep the chart steady (#11)',
    ].join('\n');
    if (args[0] === 'ls-tree') {
      if (args[2].startsWith('v0.1.0:')) return 'released.json\nlate.json';
      return 'released.json\nlate.json\nportraits.json\nunpublished.json\noren-0-1-0.json';
    }
    if (args[0] === 'show') {
      const [ref, path] = args[1].split(':');
      const name = path.split('/').pop().replace('.json', '');
      // late.json was a draft at v0.1.0 and published afterwards with an older date.
      const status = name === 'unpublished' || (name === 'late' && ref === 'v0.1.0') ? 'draft' : 'published';
      // oren-0-1-0.json is the last release's own entry, added after its tag.
      const release = name === 'oren-0-1-0' ? {release: '0.1.0'} : {};
      return JSON.stringify({slug: name, date: name === 'late' ? '2026-12-01' : '2026-12-10', status, title: name, summary: name, ...release});
    }
    throw Error(`unexpected git ${args.join(' ')}`);
  };
  const written = [];
  const warnings = [];
  const deployments = statuses.map((state, i) => ({id: i, sha: i === statuses.length - 1 ? production : 'b'.repeat(40), state}));
  const github = {
    paginate: {iterator: async function* () { yield {data: releases}; }},
    rest: {
      repos: {
        listDeployments: async () => ({data: deployments}),
        listDeploymentStatuses: async ({deployment_id}) => ({data: [{state: deployments[deployment_id].state}]}),
        listReleases: () => {},
        createRelease: async release => { written.push(['create', release]); return {data: {html_url: 'https://x/new'}}; },
        updateRelease: async release => { written.push(['update', release]); return {data: {html_url: 'https://x/draft'}}; },
      },
      pulls: {get: async ({pull_number}) => ({data: {title: pull_number === 10 ? 'feat(agents): add portraits' : 'fix(home): keep the chart steady', body: 'x'.repeat(5000)}})},
    },
  };
  const summary = {addHeading() { return this; }, addRaw() { return this; }, addLink() { return this; }, write: async () => {}};
  const core = {summary, warning: message => warnings.push(message)};
  return {git, gitCalls, github, core, written, warnings, context: {repo}};
}

test('drafts the next version at the commit running in production, not master', async () => {
  const f = fixture({statuses: ['failure', 'success']});
  let seen;
  const result = await cutRelease({...f, bump: 'patch', summarize: async input => {
    seen = input;
    return {headline: 'Agents get portraits', summary: 'Each agent has a portrait.', sections: [{heading: 'Added', items: ['Portraits']}]};
  }});
  const [[kind, release]] = f.written;
  assert.equal(kind, 'create');
  assert.deepEqual({tag: release.tag_name, target: release.target_commitish, name: release.name, draft: release.draft},
    {tag: 'v0.1.1', target: production, name: 'Oren 0.1.1', draft: true});
  assert.ok(f.gitCalls.includes(`log --first-parent --reverse --format=%s v0.1.0..${production}`));
  // Entries published since the last release, whatever their date, without the last release's own
  // roll-up entry; pull request bodies are capped.
  assert.deepEqual(seen.changelog.map(entry => entry.title), ['late', 'portraits']);
  assert.equal(seen.pulls[0].body.length, 1500);
  assert.match(release.body, /## Agents get portraits/);
  assert.equal(result.summarized, true);
});

test('a failed summary still produces a draft grouped from pull request titles', async () => {
  const f = fixture();
  await cutRelease({...f, bump: 'patch', summarize: async () => ({headline: '', summary: '', sections: []})});
  assert.equal(f.warnings.length, 1);
  assert.match(f.written[0][1].body, /### Added\n\n- Add portraits/);
});

test('re-running updates the open draft and never touches a published release', async () => {
  const draft = fixture({releases: [{id: 7, tag_name: 'v0.1.1', draft: true}]});
  await cutRelease({...draft, bump: 'patch'});
  assert.equal(draft.written[0][0], 'update');
  assert.equal(draft.written[0][1].release_id, 7);

  const published = fixture({releases: [{id: 7, tag_name: 'v0.1.1', draft: false}]});
  await assert.rejects(cutRelease({...published, bump: 'patch'}), /already published/);
  assert.equal(published.written.length, 0);
});

test('a refused release at an older commit says which token to set', async () => {
  const f = fixture();
  f.github.rest.repos.createRelease = async () => {
    throw Object.assign(Error('Resource not accessible by integration: workflow files changed'), {status: 403});
  };
  await assert.rejects(cutRelease({...f, bump: 'patch'}), /RELEASE_TOKEN/);
});

test('refuses when production is behind the last release or nothing was deployed', async () => {
  await assert.rejects(cutRelease({...fixture({ancestor: false}), bump: 'patch'}), /does not contain v0\.1\.0/);
  await assert.rejects(cutRelease({...fixture({statuses: ['failure']}), bump: 'patch'}), /No verified production deployment/);
});
