#!/usr/bin/env node
// node render/render.mjs --stills 0.8,5.6        -> cache/stills/*.jpg
// node render/render.mjs --fps 15 --scale 0.5 --name preview-v1 [--audio cache/mix.wav]
// node render/render.mjs --fps 60 --name "Oren Wrapped Teaser v1" --audio cache/mix.wav --out exports
// Run from OREN_WRAPPED/. Serves only /render/ and /assets/ on loopback.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = process.cwd();
const req = createRequire(path.join(root, 'render/package.json'));
const { chromium } = req('playwright-core');
const ffmpeg = req('ffmpeg-static');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
// Any Chromium-based browser works. Set CHROME_PATH to override the macOS Brave default.
const BRAVE = process.env.CHROME_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const DURATION = 22;

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = http.createServer(async (rq, rs) => {
  try {
    const u = decodeURIComponent(new URL(rq.url, 'http://x').pathname);
    if (!['/render/', '/assets/', '/cards/'].some((p) => u.startsWith(p)) || u.split('/').some((s) => s.startsWith('.'))) throw 0;
    const f = path.resolve(root, '.' + u);
    if (!f.startsWith(root + path.sep) || (await stat(f)).isDirectory()) throw 0;
    rs.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' });
    rs.end(await readFile(f));
  } catch { rs.writeHead(404); rs.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const scale = Number(opt('scale', 1));
const browser = await chromium.launch({ executablePath: BRAVE, headless: true, args: ['--force-color-profile=srgb', '--hide-scrollbars'] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('/favicon.ico') && errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/render/index.html`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  const shot = async (t, type = 'jpeg') => {
    await page.evaluate((x) => window.renderFrame(x), t);
    if (errors.length) throw Error(errors.join('\n'));
    return page.screenshot({ type, ...(type === 'jpeg' ? { quality: 92 } : {}), clip: { x: 0, y: 0, width: 1920, height: 1080 } });
  };

  if (opt('stills')) {
    const dir = path.join(root, 'cache/stills');
    await mkdir(dir, { recursive: true });
    const { writeFile } = await import('node:fs/promises');
    for (const t of opt('stills').split(',').map(Number)) await writeFile(path.join(dir, `t${t.toFixed(2)}.jpg`), await shot(t));
    console.log('stills written to', dir);
  } else {
    const fps = Number(opt('fps', 60)), from = Number(opt('from', 0)), to = Number(opt('to', DURATION));
    const outDir = path.join(root, opt('out', 'cache/previews'));
    const dest = path.join(outDir, opt('name', 'preview') + '.mp4');
    if (existsSync(dest)) throw Error('Output exists; use a new name: ' + dest);
    await mkdir(outDir, { recursive: true });
    const audio = opt('audio');
    const count = Math.round((to - from) * fps);
    const args = ['-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', 'pipe:0'];
    if (audio) args.push('-ss', String(from), '-t', String(to - from), '-i', path.resolve(audio));
    args.push('-map', '0:v:0');
    if (audio) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000');
    args.push('-c:v', 'libx264', '-preset', fps >= 60 ? 'slow' : 'veryfast', '-crf', fps >= 60 ? '16' : '22', '-pix_fmt', 'yuv420p', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-r', String(fps), '-frames:v', String(count), '-movflags', '+faststart', dest);
    const enc = spawn(ffmpeg, args, { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => enc.once('close', (c) => (c === 0 ? res() : rej(Error('ffmpeg exited ' + c)))));
    done.catch(() => {});
    const type = fps >= 60 ? 'png' : 'jpeg';
    for (let i = 0; i < count; i++) {
      const buf = await shot(from + i / fps, type);
      if (!enc.stdin.write(buf)) await once(enc.stdin, 'drain');
      if (i % 120 === 0) process.stdout.write(`frame ${i}/${count}\r`);
    }
    enc.stdin.end();
    await done;
    console.log(`\nwrote ${dest} (${count} frames @ ${fps} fps)`);
  }
} finally {
  await browser.close();
  server.close();
}
