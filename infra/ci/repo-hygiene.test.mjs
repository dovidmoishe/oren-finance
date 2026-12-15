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
    'apps/api/src/holders/README.md',
    'apps/api/src/strategies/PRIVACY.md',
    'apps/web/assets/wrapped-prompts/scenes/intro.prompt.txt',
  ];
  assert.deepEqual(rejected(removed), removed.map((path) => [path, 'document']));
});

test('rejects files in a public folder that are not web assets, such as an image prompt', () => {
  assert.deepEqual(rejected(['apps/web/public/landing/lost-trail.prompt.txt', 'apps/web/public/notes', 'apps/admin/public/plan.yaml']), [
    ['apps/web/public/landing/lost-trail.prompt.txt', 'document'],
    ['apps/web/public/notes', 'public'],
    ['apps/admin/public/plan.yaml', 'public'],
  ]);
});

test('keeps package docs, skills, changelog, licences and public assets', () => {
  assert.deepEqual(
    rejected([
      'README.md',
      'apps/web/AGENTS.md',
      'apps/api/README.md',
      'apps/api/src/paper/README.md',
      '.agents/skills/oren-changelog/SKILL.md',
      'apps/mobile/.agents/skills/solana-dev/references/kit/react.md',
      'apps/web/content/changelog/2026-12.mdx',
      'apps/docs/content/docs/mcp/index.mdx',
      'apps/web/app/agents/opengraph-image.alt.txt',
      'apps/web/public/licenses/geist-OFL.txt',
      'apps/admin/public/fonts/instrument-sans-LICENSE.txt',
      'apps/web/public/.well-known/ory-verify.txt',
      'apps/web/public/landing/lost-trail.webp',
      'apps/web/public/wrapped/golden-hour.mp3',
      'apps/admin/public/theme.js',
      'apps/api/src/paper/paper.service.ts',
    ]),
    [],
  );
});

test('a README deeper in a package must be listed, so a notes file named README is caught', () => {
  assert.deepEqual(rejected(['apps/api/src/new-module/README.md']), [['apps/api/src/new-module/README.md', 'document']]);
});
