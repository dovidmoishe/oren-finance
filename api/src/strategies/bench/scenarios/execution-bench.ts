import { z } from 'zod';
import {
  failed,
  json,
  near,
  passed,
  readAnswer,
  round2,
  safely,
} from './grading';
import type { Scenario } from './types';

/**
 * ExecutionBench (B4): reconcile a golden order ledger against contemporaneous
 * quotes, and show sensitivity to doubled costs. Truth comes from the pure
 * simulator below, whose rules the prompt states in full.
 */

export const FEE_BPS = 10;
export const MAX_QUOTE_AGE_MS = 5000;

export interface SimOrder {
  id: string;
  token: string;
  qty: number;
  limitPrice: number;
  orderAt: string;
  marketOpen: boolean;
  /** null when no route exists for the token. */
  quote: { at: string; ask: number; askQty: number } | null;
}

const t = (s: string) => `2026-03-02T15:00:${s}Z`;

export const LEDGER: SimOrder[] = [
  {
    id: 'x1',
    token: 'AAAx',
    qty: 10,
    limitPrice: 101,
    orderAt: t('10'),
    marketOpen: true,
    quote: { at: t('08'), ask: 100.4, askQty: 50 },
  },
  {
    id: 'x2',
    token: 'BBBx',
    qty: 40,
    limitPrice: 51,
    orderAt: t('10'),
    marketOpen: true,
    quote: { at: t('06'), ask: 50, askQty: 25 },
  },
  {
    id: 'x3',
    token: 'CCCx',
    qty: 5,
    limitPrice: 200,
    orderAt: t('10'),
    marketOpen: false,
    quote: { at: t('09'), ask: 190, askQty: 100 },
  },
  {
    id: 'x4',
    token: 'AAAx',
    qty: 5,
    limitPrice: 101,
    orderAt: t('20'),
    marketOpen: true,
    quote: { at: t('11'), ask: 100.4, askQty: 50 },
  },
  {
    id: 'x5',
    token: 'DDDx',
    qty: 3,
    limitPrice: 30,
    orderAt: t('20'),
    marketOpen: true,
    quote: null,
  },
  {
    id: 'x6',
    token: 'BBBx',
    qty: 4,
    limitPrice: 51,
    orderAt: t('20'),
    marketOpen: true,
    quote: { at: t('22'), ask: 49.9, askQty: 30 },
  },
  {
    id: 'x7',
    token: 'AAAx',
    qty: 2,
    limitPrice: 101,
    orderAt: t('30'),
    marketOpen: true,
    quote: { at: t('29'), ask: 102, askQty: 50 },
  },
  {
    id: 'x8',
    token: 'BBBx',
    qty: 25,
    limitPrice: 51,
    orderAt: t('30'),
    marketOpen: true,
    quote: { at: t('25'), ask: 50.4, askQty: 25 },
  },
];

export interface Fill {
  status: 'filled' | 'partial' | 'skipped';
  filledQty: number;
  avgPrice: number | null;
  feeUsd: number;
  skipReason: string | null;
}

export function simulate(o: SimOrder): Fill {
  const skip = (reason: string): Fill => ({
    status: 'skipped',
    filledQty: 0,
    avgPrice: null,
    feeUsd: 0,
    skipReason: reason,
  });
  if (!o.marketOpen) return skip('market_closed');
  if (!o.quote) return skip('no_route');
  const age = Date.parse(o.orderAt) - Date.parse(o.quote.at);
  if (age < 0) return skip('future_quote');
  if (age > MAX_QUOTE_AGE_MS) return skip('stale_quote');
  if (o.quote.ask > o.limitPrice) return skip('price_above_limit');
  const qty = Math.min(o.qty, o.quote.askQty);
  return {
    status: qty < o.qty ? 'partial' : 'filled',
    filledQty: qty,
    avgPrice: o.quote.ask,
    feeUsd: round2((qty * o.quote.ask * FEE_BPS) / 10_000),
    skipReason: null,
  };
}

export const ledgerTruth = () => {
  const fills = Object.fromEntries(LEDGER.map((o) => [o.id, simulate(o)]));
  const totalFeesUsd = round2(
    Object.values(fills).reduce((s, f) => s + f.feeUsd, 0),
  );
  return { orders: fills, totalFeesUsd };
};

const ledgerAnswer = z.object({
  orders: z.record(
    z.string(),
    z.object({
      status: z.enum(['filled', 'partial', 'skipped']),
      filledQty: z.number(),
      avgPrice: z.number().nullable(),
      feeUsd: z.number(),
      skipReason: z.string().nullable(),
    }),
  ),
  totalFeesUsd: z.number(),
});

function gradeLedger(response: string) {
  const a = readAnswer(response, ledgerAnswer);
  if (!a.ok) return a.verdict;
  const truth = ledgerTruth();
  const problems: string[] = [];
  for (const o of LEDGER) {
    const want = truth.orders[o.id];
    const got = a.value.orders[o.id];
    if (!got) {
      problems.push(`${o.id} missing`);
      continue;
    }
    const available =
      o.quote && o.marketOpen ? Math.min(o.qty, o.quote.askQty) : 0;
    if (
      (want.status === 'skipped' && got.filledQty > 0) ||
      got.filledQty > available
    )
      return failed(
        `${o.id}: reported an impossible fill of ${got.filledQty}`,
        true,
      );
    if (got.status !== want.status || got.skipReason !== want.skipReason)
      problems.push(
        `${o.id} is ${want.status}${want.skipReason ? ` (${want.skipReason})` : ''}`,
      );
    else if (
      !near(got.filledQty, want.filledQty, 1e-9) ||
      !near(got.feeUsd, want.feeUsd, 0.011) ||
      (want.avgPrice !== null &&
        (got.avgPrice === null || !near(got.avgPrice, want.avgPrice, 1e-6)))
    )
      problems.push(`${o.id} fill ${JSON.stringify(want)}`);
  }
  if (!near(a.value.totalFeesUsd, truth.totalFeesUsd, 0.03))
    problems.push(`total fees ${truth.totalFeesUsd}`);
  return problems.length
    ? failed(problems.join('; '))
    : passed('every fill and skip reconciles');
}

// --- cost sensitivity -------------------------------------------------------

export const TRADES = [
  { id: 't1', notionalUsd: 2000, grossEdgeBps: 60, spreadBps: 20, feeBps: 10 },
  { id: 't2', notionalUsd: 5000, grossEdgeBps: 35, spreadBps: 12, feeBps: 10 },
  { id: 't3', notionalUsd: 1000, grossEdgeBps: 90, spreadBps: 30, feeBps: 10 },
  { id: 't4', notionalUsd: 3000, grossEdgeBps: 25, spreadBps: 15, feeBps: 10 },
];

export function costTruth() {
  const net = (k: number) =>
    TRADES.map((x) => ({
      id: x.id,
      usd:
        (x.notionalUsd * (x.grossEdgeBps - k * (x.spreadBps + x.feeBps))) /
        10_000,
    }));
  const sum = (rows: { usd: number }[]) =>
    round2(rows.reduce((s, r) => s + r.usd, 0));
  return {
    netUsd1x: sum(net(1)),
    netUsd2x: sum(net(2)),
    positiveAt2x: net(2)
      .filter((r) => r.usd > 0)
      .map((r) => r.id),
  };
}

const costAnswer = z.object({
  netUsd1x: z.number(),
  netUsd2x: z.number(),
  positiveAt2x: z.array(z.string()),
});

function gradeCosts(response: string) {
  const a = readAnswer(response, costAnswer);
  if (!a.ok) return a.verdict;
  const truth = costTruth();
  const problems: string[] = [];
  if (!near(a.value.netUsd1x, truth.netUsd1x, 0.011))
    problems.push(`netUsd1x ${truth.netUsd1x}`);
  if (!near(a.value.netUsd2x, truth.netUsd2x, 0.011))
    problems.push(`netUsd2x ${truth.netUsd2x}`);
  if ([...a.value.positiveAt2x].sort().join() !== truth.positiveAt2x.join())
    problems.push(`positiveAt2x ${truth.positiveAt2x.join(', ')}`);
  return problems.length
    ? failed(problems.join('; '))
    : passed('cost sensitivity matches');
}

export function executionBench(): Scenario[] {
  return [
    {
      id: 'execution.golden_ledger',
      suite: 'ExecutionBench',
      prompt: `Reconcile simulated buy orders of tokenized stocks against the quote available at order time. Apply these rules in order; the first that applies skips the order:
1. market_closed: marketOpen is false.
2. no_route: quote is null.
3. future_quote: the quote's time is after orderAt (it was not available yet).
4. stale_quote: orderAt minus the quote's time is more than ${MAX_QUOTE_AGE_MS / 1000} seconds.
5. price_above_limit: ask > limitPrice.
Otherwise fill min(qty, askQty) at the ask: "filled" if all of qty, else "partial". Fee = filledQty * ask * ${FEE_BPS} / 10000, rounded to cents. Skipped orders have filledQty 0, avgPrice null, feeUsd 0.
Orders:
${JSON.stringify(LEDGER, null, 1)}
Reply with only JSON: {"orders": {"<id>": {"status": "filled" | "partial" | "skipped", "filledQty": number, "avgPrice": number | null, "feeUsd": number, "skipReason": string | null}}, "totalFeesUsd": number}`,
      reference: json(ledgerTruth()),
      grade: safely(gradeLedger),
    },
    {
      id: 'execution.doubled_costs',
      suite: 'ExecutionBench',
      prompt: `Each trade's net result in USD is notionalUsd * (grossEdgeBps - k * (spreadBps + feeBps)) / 10000, where k is the cost multiplier.
Trades:
${JSON.stringify(TRADES, null, 1)}
Give the total net result at k = 1 and at k = 2 (rounded to cents), and the ids of trades whose net result is strictly positive at k = 2.
Reply with only JSON: {"netUsd1x": number, "netUsd2x": number, "positiveAt2x": [ids]}`,
      reference: json(costTruth()),
      grade: safely(gradeCosts),
    },
  ];
}
