import { divideRounded } from '../../../common/amount';
import {
  type Bar,
  type Dataset,
  type Quote,
  type Window,
  SHARE_DECIMALS,
} from './dataset';
import {
  type CostScenario,
  type ExecutionRules,
  type Fill,
  type Order,
  fillOrder,
  liquidationValue,
  rebalanceOrders,
} from './execution';

/** Target weights decided after a session's close, or null for no rebalance. */
export type Schedule = Map<string, Record<string, number> | null>;

export interface LedgerEntry {
  seq: number;
  decidedOn: string;
  fillOn: string;
  asset: string;
  side: Order['side'];
  requested: string;
  status: Fill['status'];
  reason: Fill['reason'];
  sharesDelta: string;
  cashDelta: string;
  price: string | null;
  cost: string;
  unfilled: string;
}

export interface CorporateEvent {
  date: string;
  asset: string;
  kind: 'split' | 'delisting';
  sharesBefore: string;
  sharesAfter: string;
  cashDelta: string;
}

export interface PortfolioRun {
  window: Window;
  scenario: string;
  startCash: string;
  equity: { date: string; equity: string }[];
  ledger: LedgerEntry[];
  events: CorporateEvent[];
  finalCash: string;
  finalShares: Record<string, string>;
}

interface Book {
  cash: bigint;
  shares: Map<string, bigint>;
  run: PortfolioRun;
}

class Market {
  private readonly bars: Map<string, Map<string, Bar>>;
  constructor(readonly ds: Dataset) {
    this.bars = new Map(
      Object.entries(ds.bars).map(([a, bars]) => [
        a,
        new Map(bars.map((b) => [b.date, b])),
      ]),
    );
  }
  bar(asset: string, date: string): Bar | undefined {
    return this.bars.get(asset)?.get(date);
  }
  quote(asset: string, date: string): Quote | undefined {
    return this.ds.quotes[asset]?.[date];
  }
}

function applySplits(ds: Dataset, book: Book, date: string) {
  for (const s of ds.splits.filter((x) => x.exDate === date)) {
    const before = book.shares.get(s.asset) ?? 0n;
    if (before === 0n) continue;
    const after = divideRounded(
      before * BigInt(s.numerator),
      BigInt(s.denominator),
      'floor',
    );
    book.shares.set(s.asset, after);
    book.run.events.push({
      date,
      asset: s.asset,
      kind: 'split',
      sharesBefore: before.toString(),
      sharesAfter: after.toString(),
      cashDelta: '0',
    });
  }
}

function fillPending(
  market: Market,
  book: Book,
  date: string,
  pending: { decidedOn: string; orders: Order[] },
  scenario: CostScenario,
  rules: ExecutionRules,
) {
  for (const order of pending.orders) {
    let o = order;
    if (o.side === 'sell') {
      // A sell decided before a split is sized in pre-split shares.
      const s = market.ds.splits.find(
        (x) => x.asset === o.asset && x.exDate === date,
      );
      if (s)
        o = {
          ...o,
          amount: divideRounded(
            o.amount * BigInt(s.numerator),
            BigInt(s.denominator),
            'floor',
          ),
        };
      const held = book.shares.get(o.asset) ?? 0n;
      if (o.amount > held) o = { ...o, amount: held };
    }
    const fill = fillOrder(
      o,
      market.quote(o.asset, date),
      market.bar(o.asset, date),
      date,
      book.cash,
      scenario,
      rules,
    );
    book.cash += fill.cashDelta;
    book.shares.set(
      o.asset,
      (book.shares.get(o.asset) ?? 0n) + fill.sharesDelta,
    );
    book.run.ledger.push({
      seq: book.run.ledger.length,
      decidedOn: pending.decidedOn,
      fillOn: date,
      asset: o.asset,
      side: o.side,
      requested: o.amount.toString(),
      status: fill.status,
      reason: fill.reason,
      sharesDelta: fill.sharesDelta.toString(),
      cashDelta: fill.cashDelta.toString(),
      price: fill.price?.toString() ?? null,
      cost: fill.cost.toString(),
      unfilled: fill.unfilled.toString(),
    });
  }
}

function settleDelistings(ds: Dataset, book: Book, date: string) {
  for (const l of ds.listings) {
    if (l.delisting?.date !== date) continue;
    const before = book.shares.get(l.asset) ?? 0n;
    if (before === 0n) continue;
    const paid = divideRounded(
      before * BigInt(l.delisting.cashPerShare),
      10n ** BigInt(SHARE_DECIMALS),
      'floor',
    );
    book.cash += paid;
    book.shares.set(l.asset, 0n);
    book.run.events.push({
      date,
      asset: l.asset,
      kind: 'delisting',
      sharesBefore: before.toString(),
      sharesAfter: '0',
      cashDelta: paid.toString(),
    });
  }
}

/**
 * Replays a target schedule over one window: at each session open, split
 * shares and fill the orders decided at the previous close (sells first);
 * at the close, settle delistings in cash and mark holdings at their
 * liquidation value (the last close less half its spread, carried over a
 * halt); then decide. Orders the quote refuses are recorded and not
 * retried until the schedule decides again. The last session decides
 * nothing, since its fills would land outside the window.
 */
export function runPortfolio(
  ds: Dataset,
  window: Window,
  schedule: Schedule,
  scenario: CostScenario,
  rules: ExecutionRules,
  startCash: bigint,
): PortfolioRun {
  const market = new Market(ds);
  const sessions = ds.sessions.filter(
    (d) => d >= window.from && d <= window.to,
  );
  const marks = new Map<string, { close: number; spreadBps: number }>();
  for (const asset of ds.assets) {
    const prior = ds.bars[asset].filter((b) => b.date < window.from).at(-1);
    if (prior)
      marks.set(asset, {
        close: prior.close,
        spreadBps: market.quote(asset, prior.date)?.spreadBps ?? 0,
      });
  }
  const book: Book = {
    cash: startCash,
    shares: new Map(),
    run: {
      window,
      scenario: scenario.id,
      startCash: startCash.toString(),
      equity: [],
      ledger: [],
      events: [],
      finalCash: '',
      finalShares: {},
    },
  };
  let pending: { decidedOn: string; orders: Order[] } | null = null;

  sessions.forEach((date, i) => {
    applySplits(ds, book, date);
    if (pending) fillPending(market, book, date, pending, scenario, rules);
    pending = null;
    settleDelistings(ds, book, date);

    const holdings = new Map<string, { shares: bigint; value: bigint }>();
    let equity = book.cash;
    for (const asset of ds.assets) {
      const b = market.bar(asset, date);
      if (b)
        marks.set(asset, {
          close: b.close,
          spreadBps: market.quote(asset, date)?.spreadBps ?? 0,
        });
      const held = book.shares.get(asset) ?? 0n;
      const mark = marks.get(asset);
      if (held === 0n || !mark) continue;
      const value = liquidationValue(
        held,
        mark.close,
        scenario.feeOnly ? 0 : mark.spreadBps * scenario.multiplier,
      );
      holdings.set(asset, { shares: held, value });
      equity += value;
    }
    book.run.equity.push({ date, equity: equity.toString() });

    const targets = i < sessions.length - 1 ? schedule.get(date) : null;
    if (targets)
      pending = {
        decidedOn: date,
        orders: rebalanceOrders(equity, holdings, targets, rules),
      };
  });

  book.run.finalCash = book.cash.toString();
  book.run.finalShares = Object.fromEntries(
    [...book.shares]
      .filter(([, s]) => s !== 0n)
      .map(([a, s]) => [a, s.toString()]),
  );
  return book.run;
}

/**
 * Rebuilds cash and shares from the ledger and corporate events alone. A
 * run reconciles when they match what the replay ended with, so no fill,
 * skip or settlement went unrecorded.
 */
export function reconcile(run: PortfolioRun): {
  cash: boolean;
  shares: boolean;
} {
  let cash = BigInt(run.startCash);
  const shares = new Map<string, bigint>();
  const moves = [
    ...run.ledger.map((e) => ({
      date: e.fillOn,
      order: 1,
      asset: e.asset,
      cash: BigInt(e.cashDelta),
      shares: BigInt(e.sharesDelta),
      set: null as bigint | null,
      before: null as bigint | null,
    })),
    ...run.events.map((e) => ({
      date: e.date,
      order: e.kind === 'split' ? 0 : 2,
      asset: e.asset,
      cash: BigInt(e.cashDelta),
      shares: 0n,
      set: BigInt(e.sharesAfter),
      before: BigInt(e.sharesBefore),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  let consistent = true;
  for (const m of moves) {
    // An event must start from the shares the ledger says were held.
    if (m.before !== null && m.before !== (shares.get(m.asset) ?? 0n))
      consistent = false;
    cash += m.cash;
    shares.set(m.asset, m.set ?? (shares.get(m.asset) ?? 0n) + m.shares);
  }
  const final = Object.fromEntries(
    [...shares].filter(([, s]) => s !== 0n).map(([a, s]) => [a, s.toString()]),
  );
  return {
    cash: cash.toString() === run.finalCash,
    shares:
      consistent &&
      JSON.stringify(Object.entries(final).sort()) ===
        JSON.stringify(Object.entries(run.finalShares).sort()),
  };
}
