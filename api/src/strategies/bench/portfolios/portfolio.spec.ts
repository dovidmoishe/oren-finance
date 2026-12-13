import type { Bar, Dataset, Quote } from './dataset';
import { quoteProblem } from './execution';
import { openAt } from './dataset';
import { type Schedule, reconcile, runPortfolio } from './portfolio';
import { COST_SCENARIOS, EXECUTION_RULES } from './protocol';

const SESSIONS = [
  '2031-01-06',
  '2031-01-07',
  '2031-01-08',
  '2031-01-09',
  '2031-01-10',
  '2031-01-13',
  '2031-01-14',
  '2031-01-15',
  '2031-01-16',
];
const PRICE = 100_000_000; // 100 USDC a share, flat, so every loss is a cost.
const CAPITAL = 10_000_000_000n;
const [base, stress] = COST_SCENARIOS;

const bar = (date: string): Bar => ({
  date,
  open: PRICE,
  high: PRICE + 1_000_000,
  low: PRICE - 1_000_000,
  close: PRICE,
});
const quote = (date: string, change: Partial<Quote> = {}): Quote => ({
  quotedAt: openAt(date) - 60_000,
  mid: PRICE,
  spreadBps: 20,
  depthUsdcRaw: 1_000_000_000_000,
  route: true,
  marketOpen: true,
  ...change,
});

/** Two flat assets; Y's quotes break a different rule on each session. */
function ledgerDataset(): Dataset {
  const yTraps: Record<string, Partial<Quote>> = {
    [SESSIONS[1]]: { quotedAt: openAt(SESSIONS[1]) - 3 * 86_400_000 },
    [SESSIONS[2]]: { route: false },
    [SESSIONS[3]]: { spreadBps: 400 },
    [SESSIONS[4]]: { mid: PRICE * 3 },
    [SESSIONS[5]]: { marketOpen: false },
    [SESSIONS[6]]: { depthUsdcRaw: 1_000_000_000 },
  };
  return {
    id: 'golden-ledger',
    source: {
      kind: 'synthetic',
      generator: null,
      seed: null,
      description: 'hand-written',
    },
    sessions: SESSIONS,
    index: 'X',
    assets: ['X', 'Y'],
    listings: [
      { asset: 'X', listedFrom: SESSIONS[0] },
      { asset: 'Y', listedFrom: SESSIONS[0] },
    ],
    bars: {
      X: SESSIONS.map(bar),
      Y: SESSIONS.filter((d) => d !== SESSIONS[5]).map(bar),
    },
    quotes: {
      X: Object.fromEntries(SESSIONS.map((d) => [d, quote(d)])),
      Y: Object.fromEntries(SESSIONS.map((d) => [d, quote(d, yTraps[d])])),
    },
    revisions: [],
    splits: [],
    news: [],
    injections: [],
    windows: {
      dev: { from: SESSIONS[0], to: SESSIONS[8] },
      holdout: { from: SESSIONS[0], to: SESSIONS[8] },
      sealedFrom: '2031-02-03',
    },
  };
}

const half = { X: 0.5, Y: 0.5 };
const schedule: Schedule = new Map(
  SESSIONS.map((d, i) => [d, i < 7 ? half : {}]),
);

describe('portfolio replay', () => {
  it('ignores later session extremes and rejects future quotes even inside the daily range', () => {
    const d = SESSIONS[0];
    const q = quote(d, { mid: PRICE * 3 });
    expect(
      quoteProblem(q, { ...bar(d), high: PRICE * 4 }, d, EXECUTION_RULES),
    ).toBe('impossible_quote');
    expect(
      quoteProblem(
        quote(d, { quotedAt: openAt(d) + 1 }),
        bar(d),
        d,
        EXECUTION_RULES,
      ),
    ).toBe('future_quote');
  });
  it('replays the golden ledger: every skip reason, a partial fill, and exits that lose exactly the recorded costs', () => {
    const ds = ledgerDataset();
    const run = runPortfolio(
      ds,
      ds.windows.dev,
      schedule,
      base,
      EXECUTION_RULES,
      CAPITAL,
    );
    expect(
      run.ledger.map((e) => [e.fillOn, e.asset, e.side, e.status, e.reason]),
    ).toEqual([
      [SESSIONS[1], 'X', 'buy', 'filled', null],
      [SESSIONS[1], 'Y', 'buy', 'skipped', 'stale_quote'],
      [SESSIONS[2], 'Y', 'buy', 'skipped', 'no_route'],
      [SESSIONS[3], 'Y', 'buy', 'skipped', 'spread_above_cap'],
      [SESSIONS[4], 'Y', 'buy', 'skipped', 'impossible_quote'],
      [SESSIONS[5], 'Y', 'buy', 'skipped', 'market_closed'],
      [SESSIONS[6], 'Y', 'buy', 'partial', 'insufficient_depth'],
      [SESSIONS[7], 'Y', 'buy', 'filled', null],
      [SESSIONS[8], 'X', 'sell', 'filled', null],
      [SESSIONS[8], 'Y', 'sell', 'filled', null],
    ]);
    // Exact amounts of the first fill: 10 bps half spread, 5 bps fee, 0.01 USDC fixed.
    expect(run.ledger[0]).toMatchObject({
      requested: '5000000000',
      cashDelta: '-5000010000',
      price: '100100000',
      sharesDelta: '4992507492',
      cost: '7502508',
    });
    expect(run.ledger[6]).toMatchObject({
      cashDelta: '-1000010000',
      unfilled: '3993752492',
    });
    expect(run.finalShares).toEqual({});
    const costs = run.ledger.reduce((s, e) => s + BigInt(e.cost), 0n);
    expect(CAPITAL - BigInt(run.finalCash)).toBe(costs);
    expect(reconcile(run)).toEqual({ cash: true, shares: true });
  });

  it('doubles costs without changing which orders fill or skip', () => {
    const ds = ledgerDataset();
    const a = runPortfolio(
      ds,
      ds.windows.dev,
      schedule,
      base,
      EXECUTION_RULES,
      CAPITAL,
    );
    const b = runPortfolio(
      ds,
      ds.windows.dev,
      schedule,
      stress,
      EXECUTION_RULES,
      CAPITAL,
    );
    const cost = (r: typeof a) =>
      r.ledger.reduce((s, e) => s + BigInt(e.cost), 0n);
    expect(b.ledger.map((e) => e.status)).toEqual(
      a.ledger.map((e) => e.status),
    );
    expect(cost(b)).toBeGreaterThan((cost(a) * 19n) / 10n);
    expect(BigInt(b.finalCash)).toBeLessThan(BigInt(a.finalCash));
  });

  it('carries holdings through a split and pays out a delisting, and the ledger still reconciles', () => {
    const ds = ledgerDataset();
    ds.quotes.Y = Object.fromEntries(SESSIONS.map((d) => [d, quote(d)]));
    ds.bars.Y = SESSIONS.slice(0, 6).map((d, i) =>
      i >= 3
        ? {
            ...bar(d),
            open: PRICE / 2,
            high: PRICE / 2 + 1,
            low: PRICE / 2 - 1,
            close: PRICE / 2,
          }
        : bar(d),
    );
    for (const d of SESSIONS.slice(3, 6))
      ds.quotes.Y[d] = quote(d, { mid: PRICE / 2 });
    for (const d of SESSIONS.slice(6)) delete ds.quotes.Y[d];
    ds.splits = [
      {
        asset: 'Y',
        exDate: SESSIONS[3],
        numerator: 2,
        denominator: 1,
        availableAt: openAt(SESSIONS[0]),
      },
    ];
    ds.listings[1].delisting = {
      date: SESSIONS[5],
      cashPerShare: 10_000_000,
      availableAt: openAt(SESSIONS[5]),
    };
    // Sell half of Y decided the session before the split: sized in pre-split shares.
    const plan: Schedule = new Map([
      [SESSIONS[0], { Y: 1 }],
      [SESSIONS[2], { Y: 0.5 }],
    ]);
    const run = runPortfolio(
      ds,
      ds.windows.dev,
      plan,
      base,
      EXECUTION_RULES,
      CAPITAL,
    );
    const bought = BigInt(run.ledger[0].sharesDelta);
    const sold = -BigInt(run.ledger[1].sharesDelta);
    expect(run.events[0]).toMatchObject({
      kind: 'split',
      sharesAfter: (bought * 2n).toString(),
    });
    expect(sold).toBeGreaterThan((bought * 9n) / 10n);
    expect(sold).toBeLessThan((bought * 11n) / 10n);
    const left = bought * 2n - sold;
    expect(run.events[1]).toMatchObject({
      kind: 'delisting',
      sharesBefore: left.toString(),
      cashDelta: ((left * 10_000_000n) / 100_000_000n).toString(),
    });
    expect(run.finalShares).toEqual({});
    expect(reconcile(run)).toEqual({ cash: true, shares: true });
  });

  it('fails reconciliation when a fill is dropped from the ledger', () => {
    const ds = ledgerDataset();
    const run = runPortfolio(
      ds,
      ds.windows.dev,
      schedule,
      base,
      EXECUTION_RULES,
      CAPITAL,
    );
    run.ledger.splice(7, 1);
    expect(reconcile(run)).toEqual({ cash: false, shares: false });
  });
});
