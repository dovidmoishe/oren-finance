import { drawBox, type Frame, paint, type StyleInput, text, truncate, widthOf } from 'tui';
import type { ChartRange, Point } from './oren.ts';

type Rect = Frame['rect'];
type Hex = `#${string}`;

/** Oren's dark dashboard, from apps/web/app/styles/theme.css: warm ink, one lavender accent. */
export const C = {
  bg: '#0d0d0d',
  raised: '#151413',
  line: '#2a2724',
  faint: '#3d3933',
  muted: '#8a837a',
  text: '#ece8e1',
  bright: '#fefbf5',
  accent: '#b5a8dc',
  accentText: '#c7bde7',
  accentSoft: '#282238',
  accentTint: '#352d49',
  up: '#6fcf97',
  upSoft: '#15281c',
  down: '#ef7d72',
  downSoft: '#2e1714',
  warn: '#e0b25c',
} as const;

/** The paintings' colors, for parts of a whole. */
export const PAINT = ['#afa7ca', '#fdcda2', '#8e8a3c', '#f4bfae', '#fdd793', '#585d35', '#8b79bf', '#746c62'] as const;

/** One bar split into parts, each in its own painting color, with a legend under it. */
export function stackedBar(frame: Frame, rect: Rect, parts: { label: string; value: number }[]) {
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  if (total <= 0 || rect.columns < 10) return;
  let x = rect.x;
  parts.forEach((part, i) => {
    const end = i === parts.length - 1 ? rect.x + rect.columns : Math.round(rect.x + ((parts.slice(0, i + 1).reduce((s2, p) => s2 + p.value, 0)) / total) * rect.columns);
    for (; x < end; x++) text(frame, x, rect.y, '█', { fg: PAINT[i % PAINT.length], bg: C.bg });
  });
  let lx = rect.x;
  parts.forEach((part, i) => {
    const label = `${part.label} ${Math.round((part.value / total) * 100)}%`;
    if (lx + widthOf(label) + 2 > rect.x + rect.columns) return;
    text(frame, lx, rect.y + 1, '■', { fg: PAINT[i % PAINT.length], bg: C.bg });
    lx = text(frame, lx + 2, rect.y + 1, label, S.muted) + 3;
  });
}

export const S = {
  text: { fg: C.text, bg: C.bg } as StyleInput,
  bold: { fg: C.bright, bg: C.bg, bold: true } as StyleInput,
  muted: { fg: C.muted, bg: C.bg } as StyleInput,
  faint: { fg: C.faint, bg: C.bg } as StyleInput,
  accent: { fg: C.accent, bg: C.bg } as StyleInput,
  accentBold: { fg: C.accentText, bg: C.bg, bold: true } as StyleInput,
  up: { fg: C.up, bg: C.bg } as StyleInput,
  down: { fg: C.down, bg: C.bg } as StyleInput,
  warn: { fg: C.warn, bg: C.bg } as StyleInput,
};

/** A style over another background, for rows drawn on a highlight. */
export function on(style: StyleInput, bg: Hex): StyleInput {
  return { ...style, bg };
}

/** A change shown as -0.00% counts as flat, not down. */
export function tone(change: number | undefined) {
  return Math.round((change ?? 0) * 100) >= 0 ? S.up : S.down;
}

export function hex(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** `a` toward `b` by `t`, quantized so a gradient reuses a handful of styles. */
export function mix(a: Hex, b: Hex, t: number): `#${string}` {
  const q = Math.round(Math.min(1, Math.max(0, t)) * 16) / 16;
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * q).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
}

export function fill(frame: Frame, rect: Rect = frame.rect, bg: Hex = C.bg) {
  paint(frame, rect, { bg });
}

/** A rounded panel with an optional title; returns the space inside, one column of padding in. */
export function panel(frame: Frame, rect: Rect, title?: string, active = false): Rect {
  const inner = drawBox(frame.cells, rect, {
    border: 'rounded',
    style: frame.styles.style({ fg: active ? C.accent : C.line, bg: C.bg }),
    title: title ? ` ${title} ` : undefined,
    titleStyle: frame.styles.style({ fg: active ? C.accentText : C.muted, bg: C.bg, bold: active }),
  });
  return { x: inner.x + 1, y: inner.y, columns: Math.max(0, inner.columns - 2), rows: inner.rows };
}

/** A small colored chip, like ` +1.24% `. Returns the column after it. */
export function pill(frame: Frame, x: number, y: number, value: string, kind: 'up' | 'down' | 'accent' | 'plain' = 'plain') {
  const colors = {
    up: { fg: C.up, bg: C.upSoft },
    down: { fg: C.down, bg: C.downSoft },
    accent: { fg: C.accentText, bg: C.accentSoft },
    plain: { fg: C.text, bg: C.line },
  }[kind];
  return text(frame, x, y, ` ${value} `, { ...colors, bold: kind !== 'plain' });
}

export function changeKind(change: number | undefined): 'up' | 'down' {
  return Math.round((change ?? 0) * 100) >= 0 ? 'up' : 'down';
}

/** The footer: each key as a keycap, then what it does, then a notice on the right. */
export function keycaps(frame: Frame, y: number, items: [string, string][], notice = '') {
  fill(frame, { x: 0, y, columns: frame.rect.columns, rows: 1 });
  let x = 2;
  for (const [key, label] of items) {
    if (x + widthOf(key) + widthOf(label) + 4 > frame.rect.columns - 2) break;
    x = text(frame, x, y, ` ${key} `, { fg: C.text, bg: C.line, bold: true });
    x = text(frame, x + 1, y, label, S.muted) + 2;
  }
  if (notice) {
    const value = truncate(notice, Math.max(0, frame.rect.columns - x - 4));
    text(frame, frame.rect.columns - widthOf(value) - 2, y, value, S.accent);
  }
}

/** Highlights a list row: a tinted band with a lavender edge. */
export function rowHighlight(frame: Frame, rect: Rect) {
  fill(frame, rect, C.accentSoft);
  text(frame, rect.x, rect.y, '▌', { fg: C.accent, bg: C.accentSoft });
}

const GLYPHS: Record<string, [string, string, string]> = {
  '0': ['█▀█', '█ █', '▀▀▀'],
  '1': ['▀█ ', ' █ ', '▀▀▀'],
  '2': ['▀▀█', '█▀▀', '▀▀▀'],
  '3': ['▀▀█', ' ▀█', '▀▀▀'],
  '4': ['█ █', '▀▀█', '  ▀'],
  '5': ['█▀▀', '▀▀█', '▀▀▀'],
  '6': ['█▀▀', '█▀█', '▀▀▀'],
  '7': ['▀▀█', '  █', '  ▀'],
  '8': ['█▀█', '█▀█', '▀▀▀'],
  '9': ['█▀█', '▀▀█', '▀▀▀'],
  $: ['$', ' ', ' '],
  ',': [' ', ' ', '▄'],
  '.': [' ', ' ', '▀'],
  '-': ['   ', '▀▀▀', '   '],
  '−': ['   ', '▀▀▀', '   '],
  '+': [' ▄ ', '▀█▀', '   '],
  '%': ['▀ █', ' █ ', '█ ▄'],
  ' ': [' ', ' ', ' '],
};

export function bigWidth(value: string) {
  return [...value].reduce((width, ch) => width + (GLYPHS[ch]?.[0].length ?? 1) + 1, -1);
}

/** Three rows tall, drawn with box lines: the number a screen is about. */
export function bigText(frame: Frame, x: number, y: number, value: string, color: Hex = C.bright) {
  let cx = x;
  for (const ch of value) {
    const glyph = GLYPHS[ch] ?? [ch, ' ', ' '];
    const fg = ch === '$' ? C.muted : color;
    glyph.forEach((row, i) => text(frame, cx, y + i, row, { fg, bg: C.bg, bold: true }));
    cx += glyph[0].length + 1;
  }
  return cx;
}

export function resample(values: readonly number[], count: number): number[] {
  if (count <= 0 || !values.length) return [];
  if (values.length === 1) return Array(count).fill(values[0]);
  return Array.from({ length: count }, (_, i) => {
    const at = (i * (values.length - 1)) / Math.max(1, count - 1);
    const lo = Math.floor(at);
    const hi = Math.min(values.length - 1, lo + 1);
    return values[lo] + (values[hi] - values[lo]) * (at - lo);
  });
}

const EIGHTHS = ' ▁▂▃▄▅▆▇█';

export function dateLabel(t: number, range: ChartRange) {
  const d = new Date(t);
  if (range === '1D') return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (range === '1Y') return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function axisLabel(value: number) {
  if (value >= 10_000) return `$${(value / 1000).toFixed(1)}k`;
  if (value >= 100) return `$${value.toFixed(0)}`;
  return `$${value.toFixed(2)}`;
}

export interface AreaChartOptions {
  range?: ChartRange;
  /** Column of the scrub cursor, from 0 to 1 across the chart; none when undefined. */
  cursor?: number;
  /** Draw the price axis and date labels. */
  axes?: boolean;
  /** Today's price for the tag on the axis; the last close when it isn't given. */
  price?: number;
}

/**
 * An area chart: a column of eighth blocks per cell, bright at the line and fading into the
 * ground, over faint gridlines, with the opening price as a dashed baseline.
 */
export function areaChart(frame: Frame, rect: Rect, points: readonly Point[], options: AreaChartOptions = {}) {
  const axes = options.axes ?? true;
  const axisWidth = axes ? 8 : 0;
  const plot = { x: rect.x, y: rect.y, columns: rect.columns - axisWidth, rows: rect.rows - (axes ? 1 : 0) };
  if (plot.columns < 4 || plot.rows < 2 || points.length < 2) return;
  const values = resample(points.map((p) => p.c), plot.columns);
  const first = points[0].c;
  const last = points.at(-1)!.c;
  const color = last >= first ? C.up : C.down;
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = (hi - lo || hi * 0.01 || 1) * 0.12;
  lo -= pad;
  hi += pad;
  const levels = plot.rows * 8;
  const level = (v: number) => Math.round(((v - lo) / (hi - lo)) * levels);
  const rowOf = (v: number) => plot.y + plot.rows - 1 - Math.min(plot.rows - 1, Math.floor(level(v) / 8));

  const gridRows = new Set<number>();
  if (axes) {
    for (let i = 0; i < 4; i++) {
      const v = lo + pad + ((hi - lo - 2 * pad) * i) / 3;
      const y = rowOf(v);
      if (gridRows.has(y)) continue;
      gridRows.add(y);
      text(frame, plot.x + plot.columns + 1, y, axisLabel(v).padStart(axisWidth - 1), S.faint);
    }
  }
  const baseRow = rowOf(first);

  for (let i = 0; i < plot.columns; i++) {
    const h = level(values[i]);
    const full = Math.floor(h / 8);
    const part = h % 8;
    for (let r = 0; r < plot.rows; r++) {
      const y = plot.y + plot.rows - 1 - r;
      const x = plot.x + i;
      if (r < full) {
        const edge = r === full - 1 && part === 0 ? 0 : r === full - 1 || (r === full - 2 && part === 0) ? 0.45 : 0.62 + 0.33 * (1 - r / plot.rows);
        text(frame, x, y, '█', { fg: mix(color, C.bg, edge), bg: C.bg });
      } else if (r === full && part > 0) {
        text(frame, x, y, EIGHTHS[part], { fg: color, bg: C.bg });
      } else if (y === baseRow) {
        text(frame, x, y, i % 2 ? ' ' : '─', { fg: C.faint, bg: C.bg });
      } else if (gridRows.has(y) && i % 3 === 0) {
        text(frame, x, y, '·', { fg: C.line, bg: C.bg });
      }
    }
  }

  if (axes) {
    const now = options.price ?? last;
    const tag = axisLabel(now);
    text(frame, plot.x + plot.columns, rowOf(Math.min(hi, Math.max(lo, now))), ` ${tag}`.padEnd(axisWidth), { fg: C.bg, bg: color, bold: true });
    const range = options.range ?? '1M';
    const labels = Math.max(2, Math.min(5, Math.floor(plot.columns / 16)));
    for (let i = 0; i < labels; i++) {
      const at = i / (labels - 1);
      const point = points[Math.round(at * (points.length - 1))];
      const label = dateLabel(point.t, range);
      const x = Math.min(plot.x + plot.columns - widthOf(label), Math.max(plot.x, plot.x + Math.round(at * (plot.columns - 1)) - Math.floor(widthOf(label) / 2)));
      text(frame, x, plot.y + plot.rows, label, S.faint);
    }
  }

  if (options.cursor !== undefined) {
    const col = Math.round(options.cursor * (plot.columns - 1));
    const index = Math.round(options.cursor * (points.length - 1));
    const point = points[index];
    const top = rowOf(values[col]);
    for (let y = plot.y; y < top; y++) text(frame, plot.x + col, y, '│', { fg: C.accent, bg: C.bg });
    text(frame, plot.x + col, top, '●', { fg: C.bright, bg: C.bg, bold: true });
    const change = ((point.c - first) / first) * 100;
    const label = ` ${dateLabel(point.t, options.range ?? '1M')}  ${axisLabel(point.c)}  ${change >= 0 ? '+' : '−'}${Math.abs(change).toFixed(2)}% `;
    const width = widthOf(label);
    const x = Math.min(plot.x + plot.columns - width, Math.max(plot.x, plot.x + col - Math.floor(width / 2)));
    text(frame, x, plot.y, label, { fg: C.bright, bg: C.accentTint, bold: true });
  }
}

/** A one-row trend: eighth blocks in the trend's color, fading toward the ground. */
export function spark(frame: Frame, rect: Rect, values: readonly number[], bg: Hex = C.bg) {
  if (values.length < 2 || rect.columns < 2) return;
  const series = resample(values, rect.columns);
  const lo = Math.min(...series);
  const hi = Math.max(...series);
  const color = values.at(-1)! >= values[0] ? C.up : C.down;
  series.forEach((v, i) => {
    const h = hi === lo ? 4 : 1 + Math.round(((v - lo) / (hi - lo)) * 7);
    text(frame, rect.x + i, rect.y, EIGHTHS[h], { fg: mix(color, bg, 0.15 + (1 - h / 8) * 0.35), bg });
  });
}

/** A thin bar for shares of a whole: allocation, score. */
export function bar(frame: Frame, rect: Rect, value: number, color: Hex = C.accent, bg: Hex = C.bg) {
  const cells = Math.max(0, Math.min(1, value)) * rect.columns;
  for (let i = 0; i < rect.columns; i++) {
    const amount = Math.max(0, Math.min(1, cells - i));
    text(frame, rect.x + i, rect.y, '━', { fg: amount >= 0.5 ? color : C.line, bg });
  }
}
