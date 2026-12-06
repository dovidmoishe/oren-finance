// Oren Wrapped teaser. Every frame is a pure function of t (seconds). No clocks, no randomness.
export const DURATION = 22;
const W = 1920, H = 1080;
const INSET = { x: 88, y: 112, w: 1744, h: 904, r: 30 };
const FULL = { x: 0, y: 0, w: W, h: H, r: 0 };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const seg = (t, a, b) => clamp((t - a) / (b - a));
const lerp = (a, b, p) => a + (b - a) * p;
const expoOut = (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p));
const p4Out = (p) => 1 - Math.pow(1 - p, 4);
const sineInOut = (p) => -(Math.cos(Math.PI * p) - 1) / 2;
const $ = (id) => document.getElementById(id);

// ---- Timeline (120 BPM: one beat = 0.5 s; the music's drop lands at 8.0 s) ----
const SHOTS = [
  { id: 's-hook', t0: 0, t1: 2.0 },
  { id: 's-night', t0: 2.0, t1: 3.5 },
  { id: 's-first', t0: 3.5, t1: 5.0 },
  { id: 's-top', t0: 5.0, t1: 6.5 },
  { id: 's-type', t0: 6.5, t1: 8.0 },
  { id: 's-wrap', t0: 8.0, t1: 10.0 },
  { id: 's-phone', t0: 10.0, t1: 99 },
];
const CAPS = [
  { t0: 0.5, t1: 2.0, text: 'Your wallet kept the receipts.' },
  { t0: 2.0, t1: 3.5, text: 'Your 3am trades.' },
  { t0: 3.5, t1: 5.0, text: 'Your first trade.' },
  { t0: 5.0, t1: 6.5, text: 'Your number one.' },
  { t0: 6.5, t1: 6.875, text: 'Diamond Hands', kick: true },
  { t0: 6.875, t1: 7.25, text: 'Certified Degen', kick: true },
  { t0: 7.25, t1: 7.625, text: 'The Collector', kick: true },
  { t0: 7.625, t1: 8.0, text: 'Day Trader', kick: true },
];
const CENTER = { t0: 8.3, t1: 9.9, text: '2026, wrapped.' };
const END_H = ['Your year in trading,', 'wrapped.'];
const END_S = 'Stocks and crypto · oren.finance/wrapped';

// Card fans: [file, x offset, rotation, y drop]; the middle one sits in front.
const FAN_POS = [[-645, -6, 40], [-340, -3, 12], [0, 0, 0], [340, 3, 12], [645, 6, 40]];
const FANS = [
  { t0: 10.1, t1: 13.0, cards: ['stocks-volume', 'stocks-top', 'stocks-card', 'stocks-month', 'stocks-persona'] },
  { t0: 13.1, t1: 16.0, cards: ['crypto-fees', 'crypto-volume', 'crypto-card', 'crypto-clock', 'crypto-rank'] },
];
const LIFT_ORDER = [1, 3, 0, 4];

// ---- Build DOM once ----
function words(el, text) {
  el.innerHTML = '';
  return text.split(' ').map((w, i, all) => {
    const s = document.createElement('span');
    s.className = 'w';
    s.textContent = w + (i < all.length - 1 ? ' ' : '');
    el.appendChild(s);
    return s;
  });
}
const caps = CAPS.map((c) => {
  const box = document.createElement('div');
  box.className = 'cap';
  box.innerHTML = `<div class="kick">Trader type</div><div class="ln"></div>`;
  $('caps').appendChild(box);
  if (!c.kick) box.querySelector('.kick').style.display = 'none';
  return { ...c, box, kick: c.kick ? box.querySelector('.kick') : null, ws: words(box.querySelector('.ln'), c.text) };
});
const centerWs = words($('center'), CENTER.text);
const endLines = END_H.map((line) => {
  const d = document.createElement('div');
  $('endh').appendChild(d);
  return words(d, line);
});
const endSub = words($('ends'), END_S);
const fanImgs = FANS.map((f) => f.cards.map((c) => {
  const im = document.createElement('img');
  im.src = `/cards/${c}.png`;
  $('fan').appendChild(im);
  return im;
}));
const headWs = { stocks: null, crypto: null };
$('fanhead').innerHTML = '<span id="fh-a">Your year in </span><span id="fh-b" class="w" style="display:inline-block;min-width:200px;text-align:left"></span>';

// Hook: rows of trades as receipts. Tickers and sides only: no amounts, no readable signatures.
const TICKERS = [
  ['NVDA', 'stock-nvidia.png'], ['AAPL', 'stock-apple.png'], ['TSLA', 'stock-tesla.png'],
  ['MSFT', 'stock-microsoft.png'], ['SOL', 'sol.png'],
];
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 64; i++) {
  const [tk, img] = TICKERS[Math.floor(rnd() * TICKERS.length)];
  const r = document.createElement('div');
  r.className = 'row';
  r.innerHTML = `<img src="/assets/icons/${img}"><span class="tk">${tk}</span><span class="side">${rnd() > 0.42 ? 'Buy' : 'Sell'}</span><span class="sig" style="width:${Math.round(150 + rnd() * 260)}px"></span>`;
  $('rows').appendChild(r);
}

// ---- Helpers ----
function revealAt(ws, t, t0, opts = {}) {
  const { stagger = 0.06, dur = 0.5, rise = 26, blur = 9 } = opts;
  ws.forEach((w, i) => {
    const s = t0 + i * stagger;
    const p = p4Out(seg(t, s, s + dur));
    w.style.opacity = p;
    w.style.transform = `translateY(${(1 - p) * rise}px) scale(${lerp(0.97, 1, p)})`;
    w.style.filter = p < 0.999 ? `blur(${((1 - p) * blur).toFixed(2)}px)` : 'none';
  });
}
function rect(el, r) {
  Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', borderRadius: r.r + 'px' });
}
const mix = (a, b, p) => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p), r: lerp(a.r, b.r, p) });

// ---- Frame ----
export function renderFrame(t) {
  // Window: inset, full-bleed on the drop, back to inset for the phone.
  const open = expoOut(seg(t, 8.0, 8.8));
  const close = expoOut(seg(t, 10.0, 10.9));
  const win = mix(INSET, FULL, open * (1 - close));
  rect($('win'), win);
  const onDark = open * (1 - close);
  $('logotext').style.color = `rgb(${lerp(19, 255, onDark)},${lerp(16, 255, onDark)},${lerp(12, 255, onDark)})`;

  // Shots: quick dissolve in, slow push while held.
  SHOTS.forEach((s, i) => {
    const el = $(s.id);
    const fade = i === 0 ? 1 : sineInOut(seg(t, s.t0 - 0.06, s.t0 + 0.14));
    const next = SHOTS[i + 1];
    const gone = next && t >= next.t0 + 0.14;
    el.style.opacity = t < s.t0 - 0.06 || gone ? 0 : fade;
    el.style.zIndex = i;
    const img = el.querySelector('img.bg');
    if (img) {
      const p = seg(t, s.t0, Math.min(s.t1, s.t0 + 6));
      let sc = lerp(1.06, 1.13, sineInOut(p));
      let filt = 'none';
      if (s.id === 's-wrap') sc = lerp(1.14, 1.04, expoOut(seg(t, 8.0, 10.0)));
      if (s.id === 's-phone') {
        sc = lerp(1.1, 1.04, expoOut(seg(t, 10.0, 18)));
        const b = lerp(0, 16, sineInOut(seg(t, 10.2, 11.2)));
        filt = b > 0.01 ? `blur(${b.toFixed(2)}px) brightness(${lerp(1, 0.86, seg(t, 10.2, 11.2)).toFixed(3)})` : 'none';
      }
      img.style.transform = `scale(${sc.toFixed(4)})`;
      img.style.filter = filt;
    }
  });

  // Hook rows: race up, stop hard at 0.45 s, then drift.
  const travel = 1700 * expoOut(seg(t, 0, 0.55)) + 22 * t;
  $('rows').style.transform = `translateY(${(500 - travel).toFixed(1)}px)`;
  $('rows').style.filter = t < 0.4 ? `blur(${(lerp(6, 0, seg(t, 0.15, 0.4))).toFixed(2)}px)` : 'none';
  $('rows').style.opacity = lerp(1, 0.5, seg(t, 0.5, 1.0));

  // Bottom shade for captions; left shade for the end card.
  $('shade').style.opacity = t < 8.0 ? 1 : 1 - seg(t, 8.0, 8.3) + seg(t, 10.0, 10.6) * 0;
  $('shade').style.zIndex = 20;
  $('leftshade').style.opacity = sineInOut(seg(t, 15.9, 16.8));
  $('leftshade').style.zIndex = 21;

  // Captions.
  caps.forEach((c, i) => {
    const on = t >= c.t0 - 0.001 && t < c.t1;
    c.box.style.opacity = on ? 1 : 0;
    c.box.style.zIndex = 30;
    if (!on) return;
    if (c.kick) {
      // Trader-type titles roll on the beat: fast blur swap, the kicker stays put.
      c.kick.style.opacity = 1;
      revealAt(c.ws, t, c.t0, { stagger: 0.02, dur: 0.2, rise: 34, blur: 10 });
    } else {
      revealAt(c.ws, t, c.t0 + (i === 0 ? 0 : 0.05), { stagger: 0.07, dur: 0.55 });
    }
  });

  // Centre line on the full-bleed drop.
  $('center').style.zIndex = 30;
  const cOut = 1 - sineInOut(seg(t, CENTER.t1 - 0.2, CENTER.t1));
  $('center').style.opacity = t < CENTER.t0 || t > CENTER.t1 ? 0 : cOut;
  revealAt(centerWs, t, CENTER.t0, { stagger: 0.09, dur: 0.6, rise: 30, blur: 12 });

  // Card fans: stocks, then crypto. Cards rise in on a stagger; one lifts on each beat.
  $('fan').style.zIndex = 40;
  $('fanhead').style.zIndex = 41;
  const cxW = 960 - win.x, baseY = 948 - win.y;
  FANS.forEach((f, k) => {
    fanImgs[k].forEach((im, i) => {
      const order = [2, 1, 3, 0, 4].indexOf(i);
      const inP = expoOut(seg(t, f.t0 + order * 0.06, f.t0 + order * 0.06 + 0.9));
      const outP = Math.pow(seg(t, f.t1 - 0.05 + order * 0.03, f.t1 + 0.35 + order * 0.03), 2);
      const [dx, rot, dy] = FAN_POS[i];
      const beat = Math.floor((t - (f.t0 + 0.9)) / 0.5);
      const lifted = beat >= 0 && LIFT_ORDER[beat % 4] === i && t < f.t1 - 0.1;
      const lp = lifted ? p4Out(seg((t - (f.t0 + 0.9)) % 0.5, 0, 0.25)) : 0;
      const center = i === 2;
      const sc = (center ? 1.14 : 1) * lerp(0.9, 1, inP) * (1 + 0.04 * lp);
      const y = baseY - 587 + dy + (1 - inP) * 700 + outP * 760 - 34 * lp;
      im.style.left = (cxW - 165 + dx * lerp(0.4, 1, inP)) + 'px';
      im.style.top = y + 'px';
      im.style.transform = `rotate(${rot * inP}deg) scale(${sc.toFixed(4)})`;
      im.style.zIndex = [1, 2, 5, 3, 4][i];
      im.style.opacity = t < f.t0 || t > f.t1 + 0.5 ? 0 : clamp(inP * 1.6) * (1 - outP);
    });
  });
  const kind = t < 13.0 ? 'stocks.' : 'crypto.';
  const fb = $('fh-b');
  if (fb.textContent !== kind) fb.textContent = kind;
  const hp = p4Out(seg(t, 10.3, 10.85)), swapP = p4Out(seg(t, 13.0, 13.35));
  $('fanhead').style.opacity = t < 10.3 || t > 16.0 ? 0 : hp * (1 - seg(t, 15.75, 16.0));
  $('fanhead').style.transform = `translateY(${(1 - hp) * 20}px)`;
  fb.style.transform = t >= 13.0 ? `translateY(${(1 - swapP) * 30}px)` : 'none';
  fb.style.filter = t >= 13.0 && swapP < 0.999 ? `blur(${((1 - swapP) * 10).toFixed(2)}px)` : 'none';
  fb.style.opacity = t >= 13.0 ? swapP : 1;

  // End: both summary cards slide in on the right.
  $('endcards').style.zIndex = 42;
  [['ec-stocks', 1372, 7, 16.15], ['ec-crypto', 1262, -4, 16.27]].forEach(([id, x, rot, t0]) => {
    const p = expoOut(seg(t, t0, t0 + 1.0));
    const el = $(id);
    el.style.left = (x + (1 - p) * 520 - win.x) + 'px';
    el.style.top = (250 + (id === 'ec-stocks' ? -20 : 40) - win.y) + 'px';
    el.style.transform = `rotate(${(rot * p).toFixed(3)}deg)`;
    el.style.opacity = t < t0 ? 0 : clamp(p * 1.5);
    el.style.zIndex = id === 'ec-crypto' ? 2 : 1;
  });

  // End card.
  $('end').style.zIndex = 35;
  $('end').style.opacity = t < 16.3 ? 0 : 1;
  endLines.forEach((ws, k) => revealAt(ws, t, 16.45 + k * 0.22, { stagger: 0.07, dur: 0.6 }));
  revealAt(endSub, t, 17.25, { stagger: 0.03, dur: 0.5, rise: 14, blur: 6 });
}

// ---- Boot ----
const imgs = [...document.images];
Promise.all([document.fonts.ready, ...imgs.map((i) => i.decode().catch(() => {}))]).then(() => {
  window.renderFrame = renderFrame;
  const q = new URLSearchParams(location.search).get('t');
  renderFrame(q ? Number(q) : 0);
  window.__ready = true;
});
