import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const OPEN = /go\(\{\s*kind:\s*'approve'/g;

export function approvalOpens(source: string): number {
  return [...source.matchAll(OPEN)].length;
}

test('approval is opened in one place, and that place drops the cached portfolio', () => {
  const source = readFileSync(new URL('./app.ts', import.meta.url), 'utf8');
  assert.equal(
    approvalOpens(source),
    1,
    "Open approval from openApproval. A second direct navigation is how chat kept the pre-trade portfolio: clear loads.delete('portfolio') inside openApproval.",
  );
  const start = source.indexOf('function openApproval');
  assert.ok(start >= 0, "Add openApproval. It clears the portfolio cache, then opens approval.");
  const body = source.slice(start, source.indexOf('\n  function ', start + 10));
  assert.match(body, /loads\.delete\('portfolio'\)/);
  assert.match(body, /kind:\s*'approve'/);
});
