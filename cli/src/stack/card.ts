import { execFile } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Stack } from './stack.ts';

const PAINTING = new URL('../../assets/valley.jpg', import.meta.url);
const SANS = 'Inter, Helvetica Neue, Helvetica, Arial, sans-serif';
const MONO = 'JetBrains Mono, SF Mono, Menlo, monospace';

function escape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function clip(value: string, max: number) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** The share card as SVG, 1200 by 675 for X: the valley painting with the stack on a warm panel. */
export function cardSvg(stack: Stack): string {
  const painting = readFileSync(PAINTING).toString('base64');
  const rows = stack.stocks.slice(0, 4);
  const most = Math.max(...rows.map((r) => r.evidence.length), 1);
  const body = rows
    .map((row, i) => {
      const y = 282 + i * 68;
      const bar = Math.max(18, Math.round((row.evidence.length / most) * 150));
      return `
  <text x="96" y="${y}" font-family="${MONO}" font-size="32" font-weight="700" fill="#13100c">${escape(row.ticker!)}</text>
  <text x="222" y="${y - 6}" font-family="${SANS}" font-size="19" font-weight="600" fill="#13100c">${escape(row.name)}</text>
  <rect x="${470 - bar}" y="${y - 21}" width="${bar}" height="10" rx="5" fill="#8b79bf"/>
  <text x="222" y="${y + 18}" font-family="${SANS}" font-size="15" fill="#746c62">${escape(clip(row.evidence.slice(0, 3).join(' · '), 32))}</text>`;
    })
    .join('');
  const privateNames = stack.others.slice(0, 3).map((o) => o.name).join(', ');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="675" viewBox="0 0 1200 675">
  <defs>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#3e3062" flood-opacity="0.22"/></filter>
  </defs>
  <image href="data:image/jpeg;base64,${painting}" xlink:href="data:image/jpeg;base64,${painting}" x="0" y="0" width="1200" height="675" preserveAspectRatio="xMidYMid slice"/>
  <rect x="56" y="56" width="456" height="563" rx="24" fill="#fefbf5" fill-opacity="0.95" filter="url(#shadow)"/>
  <text x="96" y="116" font-family="${SANS}" font-size="22" font-weight="700" fill="#6e5ba1">oren</text>
  <text x="96" y="176" font-family="${SANS}" font-size="38" font-weight="700" fill="#13100c">My codebase</text>
  <text x="96" y="220" font-family="${SANS}" font-size="38" font-weight="700" fill="#13100c">runs on</text>${body}
  ${privateNames && rows.length < 4 ? `<text x="96" y="${282 + rows.length * 68 - 4}" font-family="${SANS}" font-size="14" fill="#958e84">${escape(clip(`Also ${privateNames}`, 46))}</text>` : ''}
  <rect x="96" y="551" width="244" height="36" rx="10" fill="#13100c"/>
  <text x="218" y="575" text-anchor="middle" font-family="${MONO}" font-size="16" font-weight="600" fill="#fefbf5">npx oren-finance stack</text>
  <text x="472" y="575" text-anchor="end" font-family="${SANS}" font-size="16" fill="#746c62">oren.finance</text>
</svg>`;
}

/** Renders the card to a PNG in Downloads (or the home folder) and returns where it went. */
export async function saveCard(stack: Stack, dir = defaultDir()): Promise<string> {
  const { Resvg } = await import('@resvg/resvg-js');
  const png = new Resvg(cardSvg(stack), { fitTo: { mode: 'width', value: 2400 }, font: { loadSystemFonts: true } }).render().asPng();
  const path = join(dir, `${stack.repo}-in-stocks.png`);
  writeFileSync(path, png);
  return path;
}

function defaultDir() {
  const downloads = join(homedir(), 'Downloads');
  return existsSync(downloads) ? downloads : homedir();
}

/** Puts the image on the clipboard, so it pastes straight into a post. macOS only; false elsewhere. */
export function copyImage(path: string): Promise<boolean> {
  if (process.platform !== 'darwin') return Promise.resolve(false);
  const script = `set the clipboard to (read (POSIX file ${JSON.stringify(path)}) as «class PNGf»)`;
  return new Promise((resolve) => execFile('osascript', ['-e', script], (error) => resolve(!error)));
}

/** A prefilled post. Descriptive only: what the code runs on, no claims about the stocks. */
export function postUrl(stack: Stack): string {
  const tickers = stack.stocks.slice(0, 4).map((s) => `$${s.ticker}`).join(' ');
  const text = `My codebase runs on ${tickers}\n\nSee what yours runs on: npx oren-finance stack`;
  const url = 'https://oren.finance/?utm_source=terminal&utm_campaign=stack-card';
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
