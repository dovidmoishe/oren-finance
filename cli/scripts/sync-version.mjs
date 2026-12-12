import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (typeof version !== 'string' || !version) throw new Error('Missing package.json version');

const target = new URL('../src/version.ts', import.meta.url);
const expected = `export const VERSION = ${JSON.stringify(version)};\n`;

if (process.argv.includes('--check')) {
  if (!existsSync(target) || readFileSync(target, 'utf8') !== expected) {
    console.error(`src/version.ts does not match package.json version ${version}. Run node scripts/sync-version.mjs to update it.`);
    process.exitCode = 1;
  }
} else {
  writeFileSync(target, expected);
}
