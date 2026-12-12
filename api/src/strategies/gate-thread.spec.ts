import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { GateThreadError, startGateThread } from './gate-thread';
import { helperPool, type HelperThread } from './sweep-helpers';
import { newSweepShare } from './sweep';

jest.setTimeout(60_000);

const DAY = 24 * 60 * 60 * 1000;
const SOURCE = `const params = { days: { type: "integer", label: "Average length in trading days", min: 20, max: 100, default: 50, step: 10 } };
function evaluate(ctx, p, state) {
  const c = ctx.closes.QQQ, avg = priorAverage(c, p.days), last = c.length ? c[c.length - 1] : null;
  const on = avg !== null && last >= avg;
  return { targets: on ? { QQQ: 1 } : {}, checks: [{ id: "above", label: "QQQ above", value: last, threshold: avg, pass: on }], state: null };
}
`;

/**
 * About seven months of synthetic QQQ closes in the Tiingo cache format: the
 * gate thread tests all of it, and this is enough to warm every allowed
 * average (up to 100 days) while keeping each gate run short.
 */
function writeHistory(dir: string) {
  const value: {
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
  }[] = [];
  for (let d = 0, t = Date.parse('2022-01-03'); d < 200; d++, t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const close = 100 + 15 * Math.sin(value.length / 45) + value.length * 0.02;
    value.push({
      date: new Date(t).toISOString(),
      open: close,
      high: close,
      low: close,
      close,
    });
  }
  writeFileSync(
    join(dir, 'tiingo-QQQ-1998-01-01-2026-11-28.json'),
    JSON.stringify({ value }),
  );
}

describe('gate thread', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'oren-gates-'));
    writeHistory(dir);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('runs the gates off the main thread and returns the report', async () => {
    const thread = startGateThread({ historyDir: dir, assets: ['QQQ'] });
    try {
      const report = await thread.run(SOURCE, 1);
      expect(report.gates.map((g) => g.id)).toEqual([
        'loads',
        'replay',
        'sweep',
        'backtest',
      ]);
      expect(report.variantsTried).toBe(1);
      const broken = await thread.run('function evaluate(', 2);
      expect(broken.passed).toBe(false);
    } finally {
      await thread.close();
    }
  });

  it('splits the param sweep across helper threads without changing the report', async () => {
    const alone = startGateThread({
      historyDir: dir,
      assets: ['QQQ'],
      helpers: 0,
    });
    const helped = startGateThread({
      historyDir: dir,
      assets: ['QQQ'],
      helpers: 2,
    });
    try {
      const [a, b] = await Promise.all([
        alone.run(SOURCE, 1),
        helped.run(SOURCE, 1),
      ]);
      expect(a.sweep.length).toBeGreaterThan(3);
      expect(b.sweep).toEqual(a.sweep);
      expect(b.gates).toEqual(a.gates);
      // A second run on the same helpers starts from a fresh share.
      const again = await helped.run(SOURCE, 2);
      expect(again.sweep).toEqual(a.sweep);
    } finally {
      await Promise.all([alone.close(), helped.close()]);
    }
  });

  it('drops a helper that exited so the next sweep does not wait on it', async () => {
    const helper = Object.assign(new EventEmitter(), {
      postMessage: jest.fn(),
    });
    const pool = helperPool([helper as unknown as HelperThread]);
    const share = newSweepShare([], { from: 0, to: 1 }, Date.now() + 1000);
    const first = pool.help(SOURCE, share);
    helper.emit('exit', 1);
    await expect(first).rejects.toThrow('sweep thread exited (1)');
    // An exited worker never answers; the pool must not ask it again.
    await expect(pool.help(SOURCE, share)).resolves.toEqual(new Map());
    expect(helper.postMessage).toHaveBeenCalledTimes(1);
  });

  it('fails runs when the history is missing', async () => {
    const thread = startGateThread({ historyDir: dir, assets: ['NOPE'] });
    try {
      await expect(thread.run(SOURCE, 1)).rejects.toBeInstanceOf(
        GateThreadError,
      );
    } finally {
      await thread.close();
    }
  });
});
