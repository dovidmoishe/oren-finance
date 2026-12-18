import test from 'node:test';
import assert from 'node:assert/strict';
import {fallbackNotes, parseNotes, pullNumbers, renderBody} from './notes.mjs';

test('pull numbers come from merge and squash subjects, once each', () => {
  assert.deepEqual(pullNumbers([
    'Merge pull request #323 from dovidmoishe/feat/web-catalog',
    'fix(home): keep the chart steady (#325)',
    'chore: tidy without a pull request',
    'Merge pull request #323 from dovidmoishe/feat/web-catalog',
  ]), [323, 325]);
});

test('fallback notes keep only changes users can notice', () => {
  const notes = fallbackNotes([
    {number: 1, title: 'feat(agents): share pixel portraits across web and mobile'},
    {number: 2, title: 'ci(deploy): cache the web build'},
    {number: 3, title: 'perf(shell): keep navigation links idle'},
    {number: 4, title: 'refactor(api): split the quote service'},
    {number: 5, title: 'fix(savings): show the API rate on the plan sheet'},
    {number: 6, title: 'Update README'},
  ]);
  assert.deepEqual(notes.sections, [
    {heading: 'Added', items: ['Share pixel portraits across web and mobile']},
    {heading: 'Improved', items: ['Keep navigation links idle']},
    {heading: 'Fixed', items: ['Show the API rate on the plan sheet']},
  ]);
});

test('model notes are checked before they reach a draft', () => {
  const valid = {headline: 'Agents get portraits', summary: 'Each agent has a portrait.', sections: [
    {heading: 'Fixed', items: ['Charts stay steady']}, {heading: 'Added', items: ['Portraits']}, {heading: 'Improved', items: []},
  ]};
  assert.deepEqual(parseNotes(valid).sections.map(section => section.heading), ['Added', 'Fixed']);
  assert.throws(() => parseNotes({...valid, headline: 'x'.repeat(81)}), /headline/);
  assert.throws(() => parseNotes({...valid, sections: [{heading: 'Security', items: ['x']}]}), /Unexpected section/);
  assert.throws(() => parseNotes({...valid, sections: [{heading: 'Added', items: ['a']}, {heading: 'Added', items: ['b']}]}), /Unexpected section/);
  assert.throws(() => parseNotes({...valid, sections: [{heading: 'Added', items: [' ']}]}), /empty item/);
});

test('the body lists every pull request, including ones left out of the notes', () => {
  const pulls = [{number: 2, title: 'ci(deploy): cache the web build'}];
  const body = renderBody({notes: fallbackNotes(pulls), pulls, previousTag: 'v0.1.0'});
  assert.match(body, /No user-facing changes/);
  assert.match(body, /All changes since v0\.1\.0/);
  assert.match(body, /- ci\(deploy\): cache the web build \(#2\)/);
});
