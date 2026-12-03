// node render/cards.mjs  -> cards/*.png (1080×1920 story images, transparent card art). Run from OREN_WRAPPED/.
import http from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd();
const { chromium } = createRequire(path.join(root, 'render/package.json'))('playwright-core');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = http.createServer(async (rq, rs) => {
  try {
    const u = decodeURIComponent(new URL(rq.url, 'http://x').pathname);
    if (!['/render/', '/assets/'].some((p) => u.startsWith(p)) || u.split('/').some((s) => s.startsWith('.'))) throw 0;
    const f = path.resolve(root, '.' + u);
    if (!f.startsWith(root + path.sep) || (await stat(f)).isDirectory()) throw 0;
    rs.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); rs.end(await readFile(f));
  } catch { rs.writeHead(404); rs.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true, args: ['--force-color-profile=srgb'] });
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto(`http://127.0.0.1:${server.address().port}/render/cards.html`);
  await page.waitForFunction(() => window.__ready === true);
  await mkdir(path.join(root, 'cards'), { recursive: true });
  for (const key of await page.evaluate(() => window.keys)) {
    const { w, h } = await page.evaluate((k) => window.show(k), key);
    await page.screenshot({ path: path.join(root, 'cards', key + '.png'), clip: { x: 0, y: 0, width: w, height: h }, omitBackground: true });
    console.log(key, w, h);
  }
} finally { await browser.close(); server.close(); }
