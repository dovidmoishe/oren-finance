#!/usr/bin/env node
// Fails when the repo tracks an internal document or a public web file that isn't an asset.
// Rules live in infra/ci/repo-hygiene.json.
// Usage: node infra/ci/repo-hygiene.mjs [rules.json]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Turns a glob with `*` (one path segment) and `**` (any depth) into an anchored RegExp. */
export function globToRegExp(glob) {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*' && glob[i + 1] === '*') {
      i += 1;
      if (glob[i + 1] === '/') {
        i += 1;
        source += '(?:.*/)?';
      } else {
        source += '.*';
      }
    } else if (char === '*') {
      source += '[^/]*';
    } else {
      source += char.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}

function extension(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Returns the tracked paths the rules reject, as { path, reason }. */
export function findJunk(paths, rules) {
  const documentExtensions = new Set(rules.documentExtensions);
  const publicExtensions = new Set(rules.publicExtensions);
  const allowed = rules.allowedDocuments.map(globToRegExp);
  const publicFolders = rules.publicFolders.map(globToRegExp);
  const isAllowedDocument = (path) => allowed.some((pattern) => pattern.test(path));

  const junk = [];
  for (const path of paths) {
    const ext = extension(path);
    if (documentExtensions.has(ext) && !isAllowedDocument(path)) {
      junk.push({ path, reason: 'document' });
    } else if (
      publicFolders.some((pattern) => pattern.test(path)) &&
      !publicExtensions.has(ext) &&
      !isAllowedDocument(path)
    ) {
      junk.push({ path, reason: 'public' });
    }
  }
  return junk;
}

const advice = {
  document:
    'is an internal document. Keep notes, rollout plans, research logs and image prompts in the untracked root docs/ folder. If readers of the code need it, add its path to infra/ci/repo-hygiene.json and say why in the PR.',
  public:
    'is served publicly but is not a web asset. Move it out of the public folder; keep notes and prompts in the untracked root docs/ folder.',
};

function main([rulesPath]) {
  const rules = JSON.parse(readFileSync(rulesPath ?? resolve(repoRoot, 'infra/ci/repo-hygiene.json'), 'utf8'));
  const paths = execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const junk = findJunk(paths, rules);
  for (const { path, reason } of junk) console.error(`::error file=${path}::${path} ${advice[reason]}`);
  if (junk.length === 0) console.log(`Checked ${paths.length} tracked files; no internal documents or stray public files.`);
  return junk.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
