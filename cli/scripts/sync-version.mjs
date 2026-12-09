import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (typeof version !== 'string' || !version) throw new Error('Missing package.json version');

writeFileSync(new URL('../src/version.ts', import.meta.url), `export const VERSION = ${JSON.stringify(version)};\n`);
