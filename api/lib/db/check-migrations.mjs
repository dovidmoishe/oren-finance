// Checks that the hand-written migrations and drizzle's journal agree, so a
// migration is never silently skipped in production.
//
//   node lib/db/check-migrations.mjs
//
// drizzle's migrator runs a journal entry only when its `when` is later than
// the newest migration already applied, and it reads SQL files only through
// the journal. So: indexes must run 0..n-1, each tag must name its own
// `NNNN_name.sql` file with NNNN equal to the index, `when` must strictly
// increase, and every SQL file must be in the journal.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('./migrations/', import.meta.url));
const journal = JSON.parse(readFileSync(`${folder}meta/_journal.json`, 'utf8'));
const files = readdirSync(folder).filter((name) => name.endsWith('.sql'));
const problems = [];

const tags = new Set();
let previousWhen = -Infinity;
journal.entries.forEach((entry, position) => {
  const label = `journal entry ${position} (${entry.tag})`;
  if (entry.idx !== position) problems.push(`${label}: idx is ${entry.idx}, expected ${position}`);
  const match = /^(\d{4})_[a-z0-9_]+$/.exec(entry.tag ?? '');
  if (!match) problems.push(`${label}: tag must look like 0000_snake_case_name`);
  else if (Number(match[1]) !== position)
    problems.push(`${label}: tag number ${match[1]} does not match index ${position}`);
  if (tags.has(entry.tag)) problems.push(`${label}: duplicate tag`);
  tags.add(entry.tag);
  if (!files.includes(`${entry.tag}.sql`)) problems.push(`${label}: ${entry.tag}.sql is missing`);
  if (!Number.isInteger(entry.when) || entry.when <= previousWhen)
    problems.push(`${label}: when (${entry.when}) must be later than the previous entry`);
  previousWhen = entry.when;
  if (entry.breakpoints !== true) problems.push(`${label}: breakpoints must be true`);
});

for (const file of files) {
  if (!tags.has(file.replace(/\.sql$/, '')))
    problems.push(`${file} is not in meta/_journal.json, so it would never run`);
}

if (problems.length) {
  console.error(`Migration journal check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Migration journal OK: ${journal.entries.length} migrations.`);
