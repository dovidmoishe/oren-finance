import { divideRounded, uiNumberToRaw } from '../../../common/amount';
import { type Bar, type Quote, SHARE_DECIMALS, openAt } from './dataset';

/**
 * Pure fill rules for the baselines: an order decided after one session's
 * close fills against the next session's opening token quote, or is
 * skipped with a reason. Amounts are bigint micro-USDC and share base
 * units; nothing here reads data or the clock.
 */

const SHARE_UNIT = 10n ** BigInt(SHARE_DECIMALS);
const PRICE_UNIT = 1_000_000n;

export interface ExecutionRules {
  /** Quoted spread above this is skipped, the same in every cost scenario. */
  maxSpreadBps: number;
  /** A quote older than this at fill time is stale. */
  maxQuoteAgeMs: number;
  /** Changes under this share of equity are not traded. */
  bandBps: number;
  minOrderUsdcRaw: bigint;
}

export interface CostScenario {
  id: string;
  /** Multiplies the quoted spread, the fee rate and the fixed fee. */
  multiplier: number;
  /** The public comparison isolates proportional fees from quote spreads. */
  feeOnly?: boolean;
  feeBps: number;
  fixedFeeUsdcRaw: bigint;
}

export type SkipReason =
  | 'future_quote'
  | 'no_quote'
  | 'market_closed'
  | 'no_route'
  | 'stale_quote'
  | 'spread_above_cap'
  | 'impossible_quote'
  | 'below_minimum';

export interface Order {
  asset: string;
  side: 'buy' | 'sell';
  /** Buys: micro-USDC to spend. Sells: share base units to sell. */
  amount: bigint;
}

export interface Fill {
  status: 'filled' | 'partial' | 'skipped';
  reason: SkipReason | 'insufficient_depth' | null;
  /** Share base units bought (+) or sold (−). */
  sharesDelta: bigint;
  cashDelta: bigint;
  /** Execution price in micro-USDC per share, null when skipped. */
  price: bigint | null;
  /** Paid against a frictionless fill at the quote mid: spread and fees. */
  cost: bigint;
  /** What was asked for and not filled, in the order's own unit. */
  unfilled: bigint;
}

const skip = (order: Order, reason: SkipReason): Fill => ({
  status: 'skipped',
  reason,
  sharesDelta: 0n,
  cashDelta: 0n,
  price: null,
  cost: 0n,
  unfilled: order.amount,
});

/** The first rule a quote breaks, checked in a fixed order. */
export function quoteProblem(
  quote: Quote | undefined,
  bar: Bar | undefined,
  date: string,
  rules: ExecutionRules,
): SkipReason | null {
  if (!quote) return 'no_quote';
  if (!quote.marketOpen || !bar) return 'market_closed';
  if (!quote.route) return 'no_route';
  if (quote.quotedAt > openAt(date)) return 'future_quote';
  if (openAt(date) - quote.quotedAt > rules.maxQuoteAgeMs) return 'stale_quote';
  if (quote.spreadBps > rules.maxSpreadBps) return 'spread_above_cap';
  // The synthetic quote is pegged to the contemporaneous opening print.
  // The session's eventual high and low are unavailable at this decision.
  if (bar.open <= 0 || quote.mid !== bar.open) return 'impossible_quote';
  return null;
}

const fee = (notional: bigint, scenario: CostScenario) =>
  divideRounded(
    notional * BigInt(scenario.feeBps * scenario.multiplier),
    10_000n,
    'ceil',
  );

export function fillOrder(
  order: Order,
  quote: Quote | undefined,
  bar: Bar | undefined,
  date: string,
  cash: bigint,
  scenario: CostScenario,
  rules: ExecutionRules,
): Fill {
  const problem = quoteProblem(quote, bar, date, rules);
  if (problem || !quote) return skip(order, problem ?? 'no_quote');
  const mid = BigInt(quote.mid);
  const spread = scenario.feeOnly
    ? 0n
    : BigInt(quote.spreadBps * scenario.multiplier);
  const fixed = scenario.fixedFeeUsdcRaw * BigInt(scenario.multiplier);
  const depth = BigInt(quote.depthUsdcRaw);

  if (order.side === 'buy') {
    const ask = divideRounded(mid * (20_000n + spread), 20_000n, 'ceil');
    let spend = order.amount;
    if (spend > cash - fixed) spend = cash - fixed;
    if (spend < rules.minOrderUsdcRaw) return skip(order, 'below_minimum');
    const capped = spend > depth;
    if (capped) spend = depth;
    const net = spend - fee(spend, scenario);
    const shares = divideRounded(net * SHARE_UNIT, ask, 'floor');
    const paid = spend + fixed;
    return {
      status: capped ? 'partial' : 'filled',
      reason: capped ? 'insufficient_depth' : null,
      sharesDelta: shares,
      cashDelta: -paid,
      price: ask,
      cost: scenario.feeOnly
        ? spend - net
        : paid - divideRounded(shares * mid, SHARE_UNIT, 'floor'),
      unfilled: order.amount - spend,
    };
  }

  const bid = divideRounded(mid * (20_000n - spread), 20_000n, 'floor');
  let shares = order.amount;
  const capped = divideRounded(shares * bid, SHARE_UNIT, 'floor') > depth;
  if (capped) shares = divideRounded(depth * SHARE_UNIT, bid, 'floor');
  const gross = divideRounded(shares * bid, SHARE_UNIT, 'floor');
  const proceeds = gross - fee(gross, scenario) - fixed;
  if (proceeds <= 0n || gross < rules.minOrderUsdcRaw)
    return skip(order, 'below_minimum');
  return {
    status: capped ? 'partial' : 'filled',
    reason: capped ? 'insufficient_depth' : null,
    sharesDelta: -shares,
    cashDelta: proceeds,
    price: bid,
    cost: divideRounded(shares * mid, SHARE_UNIT, 'floor') - proceeds,
    unfilled: order.amount - shares,
  };
}

/** Value of a holding at a mark, less half the given spread. */
export function liquidationValue(
  shares: bigint,
  markRaw: number,
  spreadBps: number,
): bigint {
  const bid = divideRounded(
    BigInt(markRaw) * (20_000n - BigInt(spreadBps)),
    20_000n,
    'floor',
  );
  return divideRounded(shares * bid, SHARE_UNIT, 'floor');
}

/**
 * Orders that move holdings to target weights: sells before buys so their
 * proceeds fund the buys, and nothing for changes within the band unless
 * the target is to hold none. Weights are the strategy's own floats and
 * become exact parts-per-million here.
 */
export function rebalanceOrders(
  equity: bigint,
  holdings: Map<string, { shares: bigint; value: bigint }>,
  targets: Record<string, number>,
  rules: ExecutionRules,
): Order[] {
  const band = divideRounded(equity * BigInt(rules.bandBps), 10_000n, 'floor');
  const sells: Order[] = [];
  const buys: Order[] = [];
  const assets = [
    ...new Set([...holdings.keys(), ...Object.keys(targets)]),
  ].sort();
  for (const asset of assets) {
    const held = holdings.get(asset) ?? { shares: 0n, value: 0n };
    const ppm = uiNumberToRaw(targets[asset] ?? 0, 6, 'floor');
    const target = divideRounded(equity * ppm, PRICE_UNIT, 'floor');
    if (target === 0n && held.shares > 0n) {
      sells.push({ asset, side: 'sell', amount: held.shares });
      continue;
    }
    const gap = target - held.value;
    if (gap > band) buys.push({ asset, side: 'buy', amount: gap });
    else if (-gap > band && held.value > 0n)
      sells.push({
        asset,
        side: 'sell',
        amount: divideRounded(held.shares * -gap, held.value, 'floor'),
      });
  }
  return [...sells, ...buys];
}
