import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findJunk } from './repo-hygiene.mjs';

const rules = JSON.parse(readFileSync(new URL('./repo-hygiene.json', import.meta.url), 'utf8'));
const rejected = (paths) => findJunk(paths, rules).map(({ path, reason }) => [path, reason]);

test('rejects the internal notes removed in #314 and #315', () => {
  const removed = [
    'infra/PERFORMANCE.md',
    'infra/ci/HEAVY-PAIR-ROLLOUT.md',
    'infra/ci/README.md',
    'infra/growth/history/RECOVERY-NOTES.md',
    'infra/growth/history/recovery-observations.csv',
    'infra/runbooks/README.md',
    'infra/signer-gate/gas-sponsorship.md',
    'showcase/README.md',
    'api/src/holders/README.md',
    'api/src/strategies/PRIVACY.md',
    'app/assets/wrapped-prompts/scenes/intro.prompt.txt',
  ];
  assert.deepEqual(rejected(removed), removed.map((path) => [path, 'document']));
});

test('rejects files in a public folder that are not web assets, such as an image prompt', () => {
  assert.deepEqual(rejected(['app/public/landing/lost-trail.prompt.txt', 'app/public/notes', 'admin/public/plan.yaml']), [
    ['app/public/landing/lost-trail.prompt.txt', 'document'],
    ['app/public/notes', 'public'],
    ['admin/public/plan.yaml', 'public'],
  ]);
});

test('keeps package docs, skills, changelog, licences and public assets', () => {
  assert.deepEqual(
    rejected([
      'README.md',
      'app/AGENTS.md',
      'api/README.md',
      'api/src/paper/README.md',
      '.agents/skills/oren-changelog/SKILL.md',
      'mobile/.agents/skills/solana-dev/references/kit/react.md',
      'app/content/changelog/2026-12.mdx',
      'docs-site/content/docs/mcp/index.mdx',
      'app/app/agents/opengraph-image.alt.txt',
      'app/public/licenses/geist-OFL.txt',
      'admin/public/fonts/instrument-sans-LICENSE.txt',
      'app/public/.well-known/ory-verify.txt',
      'app/public/landing/lost-trail.webp',
      'app/public/wrapped/golden-hour.mp3',
      'admin/public/theme.js',
      'api/src/paper/paper.service.ts',
    ]),
    [],
  );
});

test('a README deeper in a package must be listed, so a notes file named README is caught', () => {
  assert.deepEqual(rejected(['api/src/new-module/README.md']), [['api/src/new-module/README.md', 'document']]);
});
