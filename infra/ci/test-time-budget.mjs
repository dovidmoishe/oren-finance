#!/usr/bin/env node
// Fails when a test file runs longer than its budget in infra/ci/test-time-budget.json.
// Reads the JSON results Jest (`--json --outputFile`) and Vitest (`--reporter=json`) both write.
// Usage: node infra/ci/test-time-budget.mjs <results.json> [budget.json]
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Returns the files over budget, slowest first, as { file, seconds, limit }. */
export function overBudget(results, budget, root = repoRoot) {
  const over = [];
  for (const suite of results.testResults ?? []) {
    if (!Number.isFinite(suite.startTime) || !Number.isFinite(suite.endTime)) continue;
    const file = relative(root, suite.name).split('\\').join('/');
    const seconds = (suite.endTime - suite.startTime) / 1000;
    const limit = budget.files?.[file]?.seconds ?? budget.defaultSeconds;
    if (seconds > limit) over.push({ file, seconds, limit });
  }
  return over.sort((a, b) => b.seconds - a.seconds);
}

function main([resultsPath, budgetPath]) {
  if (!resultsPath) {
    console.error('usage: test-time-budget.mjs <results.json> [budget.json]');
    return 2;
  }
  const budget = JSON.parse(
    readFileSync(budgetPath ?? resolve(repoRoot, 'infra/ci/test-time-budget.json'), 'utf8'),
  );
  const over = overBudget(JSON.parse(readFileSync(resultsPath, 'utf8')), budget);
  for (const { file, seconds, limit } of over) {
    console.error(`::error file=${file}::${file} took ${seconds.toFixed(1)}s, over its ${limit}s budget. Shrink its fixtures or fake its timers; see "Tests" in AGENTS.md.`);
  }
  if (over.length === 0) console.log('Every test file is within its time budget.');
  return over.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
