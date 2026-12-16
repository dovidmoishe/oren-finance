import type { SessionClose } from '../coingecko/coingecko.client';
import { isNyseTradingDay } from '../paper/market-data';
import { evaluateWhatIf, whatIfSummary, type WhatIfEvent } from './what-if';

const DAY = 86_400_000;

/** One close per NYSE session from `from`, 100 then 101, 102, ... */
function closes(from: string, count: number): SessionClose[] {
  const out: SessionClose[] = [];
  for (let d = Date.parse(from); out.length < count; d += DAY)
    if (isNyseTradingDay(d)) out.push({ session: d, close: 100 + out.length });
  return out;
}

// Tuesday 1 Dec 2026, mid-session: the agent decided on Monday 30 Nov's close.
const AT = new Date('2026-12-01T15:00:00Z');
const series = closes('2026-11-30', 70);
const event = (over: Partial<WhatIfEvent> = {}): WhatIfEvent => ({
  kind: 'fill',
  side: 'buy',
  usd: 1000,
  at: AT,
  ...over,
});

describe('evaluateWhatIf', () => {
  it('measures from the close before the event, never the same day', () => {
    const result = evaluateWhatIf(event(), series, new Date('2027-04-01'));
    expect(result.baseSession).toBe('2026-11-30');
    expect(result.baseClose).toBe(100);
    // 5 sessions on: 105 against 100.
    expect(result.outcomes[0]).toMatchObject({
      sessions: 5,
      close: 105,
      effectUsd: 50,
      effectPct: 5,
    });
    expect(result.outcomes.map((o) => o.sessions)).toEqual([5, 20, 60]);
    expect(result.status).toBe('done');
  });

  it('counts a rise for a buy and a skipped sale, and against a sale and a skipped buy', () => {
    const now = new Date('2027-04-01');
    const at5 = (e: WhatIfEvent) =>
      evaluateWhatIf(e, series, now).outcomes[0].effectUsd;
    expect(at5(event())).toBe(50);
    expect(at5(event({ kind: 'skip', side: 'sell' }))).toBe(50);
    expect(at5(event({ side: 'sell' }))).toBe(-50);
    expect(at5(event({ kind: 'skip', side: 'buy' }))).toBe(-50);
  });

  it('waits for later closes, then stops waiting once they are long overdue', () => {
    const short = series.slice(0, 10);
    expect(
      evaluateWhatIf(event(), short, new Date('2026-12-20')),
    ).toMatchObject({ status: 'open', outcomes: [{ sessions: 5 }] });
    expect(
      evaluateWhatIf(event(), short, new Date('2027-05-01')),
    ).toMatchObject({ status: 'expired', outcomes: [{ sessions: 5 }] });
    // No close before the event at all: nothing to measure from, nothing stored.
    expect(
      evaluateWhatIf(event(), series.slice(1), new Date('2026-12-20')),
    ).toEqual({
      baseSession: null,
      baseClose: null,
      outcomes: [],
      status: 'open',
    });
  });
});

describe('whatIfSummary', () => {
  it('totals each kind and side at 20 sessions and leaves out rows not yet there', () => {
    const now = new Date('2027-04-01');
    const row = (e: WhatIfEvent, s = series) => ({
      ...e,
      outcomes: evaluateWhatIf(e, s, now).outcomes,
    });
    expect(
      whatIfSummary([
        row(event({ kind: 'skip' })),
        row(event({ kind: 'skip', usd: 500 })),
        row(event()),
        row(event({ kind: 'skip' }), series.slice(0, 10)),
      ]),
    ).toEqual([
      // 20 sessions on: 120 against 100, so each skipped buy missed 20%.
      {
        kind: 'skip',
        side: 'buy',
        measured: 2,
        helped: 0,
        hurt: 2,
        effectUsd: -300,
      },
      {
        kind: 'fill',
        side: 'buy',
        measured: 1,
        helped: 1,
        hurt: 0,
        effectUsd: 200,
      },
    ]);
  });
});
