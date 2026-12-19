import test from 'node:test';
import assert from 'node:assert/strict';
import {lagosDate, parseReleaseBody, releaseEntry, releaseVersion} from './changelog-entry.mjs';
import {renderBody} from './notes.mjs';
import {validateEntries} from '../../apps/web/content/changelog/model.mjs';

const notes = {
  headline: 'Agents get portraits',
  summary: 'Each agent has a portrait.',
  sections: [{heading: 'Added', items: ['Portraits', 'Mentions']}, {heading: 'Fixed', items: ['The chart stays steady']}],
};

test('a release body the cut-release workflow wrote reads back as the same notes, without the pull request list', () => {
  const body = renderBody({notes, pulls: [{number: 1, title: 'feat(agents): add portraits'}], previousTag: 'v0.1.0'});
  assert.deepEqual(parseReleaseBody(body), notes);
});

test('a person editing the draft keeps their wording: a summary over two lines and CRLF line ends', () => {
  const body = '## Agents get portraits\r\n\r\nEach agent\r\nhas a portrait.\r\n\r\n### Added\r\n\r\n* Portraits\r\n';
  assert.deepEqual(parseReleaseBody(body), {headline: 'Agents get portraits', summary: 'Each agent has a portrait.', sections: [{heading: 'Added', items: ['Portraits']}]});
});

test('notes the changelog cannot show fail instead of publishing a broken entry', () => {
  for (const body of [
    'Each agent has a portrait.',
    '## Agents get portraits',
    '## Agents\n\nSummary\n\n### Coming soon\n\n- Later',
    '## Agents\n\nSummary\n\n### Added\n\n- One\n\n### Added\n\n- Two',
    '## Agents\n\nSummary\n\n### Added\n\nA paragraph instead of a list',
  ]) assert.throws(() => parseReleaseBody(body), body);
});

test('only version tags are app releases', () => {
  assert.equal(releaseVersion('v0.2.0'), '0.2.0');
  for (const tag of ['android-1', 'v0.2', 'snapshot/v0.2.0', undefined]) assert.equal(releaseVersion(tag), null);
});

test('a release published late on a UTC evening is dated by the Lagos calendar day', () => {
  assert.equal(lagosDate('2026-12-18T23:30:00Z'), '2026-12-19');
});

test('the entry sits above entries published the same day and links the release', () => {
  const entry = releaseEntry({
    version: '0.2.0', publishedAt: '2026-12-18T10:00:00Z', url: 'https://github.com/o/r/releases/tag/v0.2.0',
    body: renderBody({notes, pulls: [], previousTag: 'v0.1.0'}),
    entries: [{date: '2026-12-18', sequence: 1}, {date: '2026-12-18'}, {date: '2026-12-17', sequence: 9}],
  });
  assert.deepEqual(
    {slug: entry.slug, date: entry.date, sequence: entry.sequence, release: entry.release, status: entry.status, title: entry.title},
    {slug: 'oren-0-2-0', date: '2026-12-18', sequence: 2, release: '0.2.0', status: 'published', title: 'Agents get portraits'},
  );
  assert.equal(validateEntries([entry]).length, 1, 'the web app accepts the entry');
  assert.deepEqual(entry.links, [{label: 'Oren 0.2.0 on GitHub', href: 'https://github.com/o/r/releases/tag/v0.2.0'}]);
});
