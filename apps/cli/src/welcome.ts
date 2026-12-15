import { drawShader, type Frame, rgb, type StyleInput, text, truncate } from 'tui';
import { S } from './ui.ts';

export type SignIn =
  | { state: 'idle'; reason?: string }
  | { state: 'opening' }
  | { state: 'waiting'; url: string }
  | { state: 'done' }
  | { state: 'error'; message: string };

const INK = [0.051, 0.051, 0.051];
const LILAC = [0.545, 0.475, 0.749];
const LAVENDER = [0.686, 0.655, 0.792];
const SKY = [0.992, 0.804, 0.635];

function mix(a: number[], b: number[], t: number) {
  return a.map((v, i) => v + (b[i] - v) * t);
}

function smooth(edge0: number, edge1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Ink in water: lilac and lavender folding through near-black, with a little sky at the crests. */
export function inkShade(width: number, height: number) {
  return (x: number, y: number, time: number) => {
    let u = (x / width - 0.5) * 4;
    let v = (y / height - 0.5) * 2.2;
    const t = time * 0.35;
    for (let i = 1; i < 4; i++) {
      u += (0.7 / i) * Math.sin(i * v + t + i * 1.7);
      v += (0.7 / i) * Math.cos(i * u - t * 0.8);
    }
    const f = 0.5 + 0.5 * Math.sin(u * 1.3 + v * 1.1);
    const edge = smooth(0, 0.18, x / width) * smooth(1, 0.82, x / width) * smooth(0, 0.3, y / height) * smooth(1, 0.7, y / height);
    let color = mix(INK, LILAC, smooth(0.45, 0.75, f) * edge);
    color = mix(color, LAVENDER, smooth(0.78, 0.92, f) * edge);
    color = mix(color, SKY, smooth(0.95, 1, f) * edge * 0.8);
    return rgb(color[0], color[1], color[2]);
  };
}

const ACCENT: StyleInput = S.accent;
const ACCENT_BOLD: StyleInput = S.accentBold;
const MUTED: StyleInput = S.muted;
const BOLD: StyleInput = S.bold;
const DONE: StyleInput = { ...S.up, bold: true };
const ERROR: StyleInput = S.down;

/** The first thing a new person sees: what Oren in the terminal is, then one key to connect. */
export function drawWelcome(frame: Frame, signIn: SignIn, spinner: string): void {
  const { columns, rows } = frame.rect;
  // The painting gives up rows before the words do: they need about 15.
  const art = { x: 0, y: 0, columns, rows: Math.max(3, Math.min(14, Math.floor(rows * 0.45), rows - 15)) };
  drawShader(frame, art, inkShade(art.columns, art.rows * 2));
  const word = ' oren ';
  text(frame, Math.floor((columns - word.length) / 2), Math.floor(art.rows / 2), word, { fg: '#fefbf5', bg: '#0d0d0d', bold: true });
  frame.animate();

  const x = Math.max(2, Math.floor((columns - 64) / 2));
  const width = Math.min(64, columns - 4);
  let y = art.rows + 2;
  const line = (value: string, style?: StyleInput, link?: string) => {
    if (y < rows - 1) text(frame, x, y, truncate(value, width), link ? { ...style, link, underline: true } : style);
    y += 1;
  };

  if (signIn.state === 'idle' || signIn.state === 'error') {
    if (signIn.state === 'idle' && signIn.reason) {
      line(signIn.reason, ACCENT);
      y += 1;
    }
    line('Your stocks, in the terminal.', BOLD);
    line('Live charts and signals. Trades you approve with your phone.', MUTED);
    y += 1;
    line('It reads your stocks and prepares trades. It can never sign:', MUTED);
    line('every trade waits for your approval in your Oren wallet.', MUTED);
    y += 1;
    if (signIn.state === 'error') {
      line(signIn.message, ERROR);
      y += 1;
    }
    // The keys come first when the screen is short: they're how you get anywhere.
    y = Math.min(y, rows - 4);
    const keys: [string, string, StyleInput][] = [
      ['enter', signIn.state === 'error' ? 'Try again' : 'Connect your Oren account', BOLD],
      ['t', 'See what this codebase runs on', MUTED],
      ['esc', 'Look around first', MUTED],
    ];
    for (const [key, label, style] of keys) {
      text(frame, x, y, key, key === 'enter' ? ACCENT_BOLD : BOLD);
      text(frame, x + 7, y, truncate(label, Math.max(0, width - 7)), style);
      y += 1;
    }
    return;
  }
  if (signIn.state === 'done') {
    line('✓ Connected', DONE);
    line(`${spinner} Loading your stocks`, MUTED);
    return;
  }
  line(`${spinner} Finish connecting in your browser`, BOLD);
  line('Sign in to Oren and approve this terminal. Then come back here.', MUTED);
  y += 1;
  if (signIn.state === 'waiting') {
    line("Browser didn't open?", MUTED);
    line(signIn.url, ACCENT, signIn.url);
    y += 1;
    text(frame, x, y, 'o', BOLD);
    text(frame, x + 2, y, 'open again', MUTED);
    text(frame, x + 15, y, 'c', BOLD);
    text(frame, x + 17, y, 'copy link', MUTED);
    text(frame, x + 29, y, 'esc', BOLD);
    text(frame, x + 33, y, 'cancel', MUTED);
  }
}
