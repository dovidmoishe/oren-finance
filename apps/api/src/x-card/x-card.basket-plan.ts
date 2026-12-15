import { z } from 'zod';
import type { XCardBasketPlan, XCardBasketWeight } from '../../types/x-card';
import { cleanCopy } from './x-card.scoring';

/**
 * Pure basket math for X cards: the weight plan stored on a card, the same plan over a
 * subset of its stocks, and the split of an amount into whole cents. No I/O.
 */

/** Bounds on one stock's whole-percent weight when a card has two or more stocks. */
export const WEIGHT_MIN = 10;
export const WEIGHT_MAX = 80;
export const REASON_MAX = 80;
const TOTAL = 100;

/** The stock fields the plan needs. */
export interface PlanStock {
  assetId: string;
}

/**
 * Whole percents in the same order as `raw`, each within the bounds and adding up to
 * exactly 100. Bounds are 10 to 80, widened when there are too few stocks to fit them
 * (one stock is 100). Non-positive or non-finite inputs count as the smallest weight;
 * all of them equal means an equal split. Rounding is largest remainder, ties to the
 * earlier stock.
 */
export function boundedPercents(raw: readonly number[]): number[] {
  const n = raw.length;
  if (n === 0) return [];
  const lo = Math.min(WEIGHT_MIN, Math.floor(TOTAL / n));
  const hi = Math.max(WEIGHT_MAX, Math.ceil(TOTAL / n));
  const positive = raw.filter((value) => Number.isFinite(value) && value > 0);
  const floor = positive.length ? Math.min(...positive) : 1;
  const weights = raw.map((value) =>
    Number.isFinite(value) && value > 0 ? value : floor,
  );
  const sum = weights.reduce((total, value) => total + value, 0);
  const shares = weights.map((value) => value / sum);

  // Find the scale whose clamped shares add up to 100. The clamped total only grows
  // with the scale, from n*lo to n*hi, and 100 lies between them.
  const clamped = (scale: number) =>
    shares.map((share) => Math.min(hi, Math.max(lo, share * scale)));
  const totalAt = (scale: number) =>
    clamped(scale).reduce((total, value) => total + value, 0);
  let low = 0;
  let high = TOTAL;
  while (totalAt(high) < TOTAL) high *= 2;
  for (let step = 0; step < 200; step += 1) {
    const mid = (low + high) / 2;
    if (totalAt(mid) < TOTAL) low = mid;
    else high = mid;
  }
  const exact = clamped(high);

  const whole = exact.map((value) => Math.floor(value + 1e-9));
  let missing = TOTAL - whole.reduce((total, value) => total + value, 0);
  const order = exact
    .map((value, index) => ({ index, remainder: value - whole[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of order) {
    if (missing <= 0) break;
    if (whole[index] >= hi) continue;
    whole[index] += 1;
    missing -= 1;
  }
  // Float drift can overshoot by a unit; take it back from the smallest remainder above lo.
  for (const { index } of [...order].reverse()) {
    if (missing >= 0) break;
    if (whole[index] <= lo) continue;
    whole[index] -= 1;
    missing += 1;
  }
  return whole;
}

/** The fallback plan: an equal split (34/33/33 for three stocks). */
export function equalPlan(stocks: readonly PlanStock[]): XCardBasketPlan {
  const percents = boundedPercents(stocks.map(() => 1));
  return {
    source: 'equal',
    weights: stocks.map((stock, index) => ({
      assetId: stock.assetId,
      weightPercent: percents[index],
    })),
  };
}

const modelAnswer = z.object({
  weights: z.array(
    z.object({
      ticker: z.string(),
      weight: z.number().int(),
      reason: z.string(),
    }),
  ),
});

/**
 * The model's weights as a plan, or null when its answer can't be used: every stock
 * must appear exactly once with a whole-number weight. Weights are clamped to 10..80
 * and renormalised to 100 here, so the model only suggests a ranking of emphasis.
 * A reason that fails the card copy rules is dropped; the weight stays.
 */
export function planFromModel(
  stocks: readonly (PlanStock & { ticker: string })[],
  answer: unknown,
): XCardBasketPlan | null {
  const parsed = modelAnswer.safeParse(answer);
  if (!parsed.success || !stocks.length) return null;
  const { weights } = parsed.data;
  if (weights.length !== stocks.length) return null;
  const byTicker = new Map(weights.map((entry) => [entry.ticker, entry]));
  if (byTicker.size !== weights.length) return null;
  const entries = stocks.map((stock) => byTicker.get(stock.ticker));
  if (entries.some((entry) => entry === undefined)) return null;
  const answered = entries.filter(
    (entry): entry is NonNullable<typeof entry> => entry !== undefined,
  );
  const percents = boundedPercents(
    answered.map(({ weight }) =>
      Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, weight)),
    ),
  );
  return {
    source: 'ai',
    weights: stocks.map((stock, index) => {
      const reason = cleanCopy(answered[index].reason, REASON_MAX);
      return {
        assetId: stock.assetId,
        weightPercent: percents[index],
        ...(reason ? { reason } : {}),
      };
    }),
  };
}

/**
 * The plan to show for a card: the stored one when it covers exactly the card's
 * stocks with valid weights, otherwise an equal split.
 */
export function planForCard(
  stocks: readonly PlanStock[],
  stored: XCardBasketPlan | null | undefined,
): XCardBasketPlan {
  if (stored && matchesStocks(stocks, stored)) {
    const byAsset = new Map(
      stored.weights.map((weight) => [weight.assetId, weight]),
    );
    const weights = stocks.flatMap((stock) => {
      const weight = byAsset.get(stock.assetId);
      if (!weight) return [];
      const { weightPercent, reason } = weight;
      return [
        {
          assetId: stock.assetId,
          weightPercent,
          ...(reason ? { reason } : {}),
        },
      ];
    });
    if (weights.length === stocks.length)
      return { source: stored.source, weights };
  }
  return equalPlan(stocks);
}

function matchesStocks(
  stocks: readonly PlanStock[],
  plan: XCardBasketPlan,
): boolean {
  if (plan.source !== 'ai' && plan.source !== 'equal') return false;
  if (!Array.isArray(plan.weights) || plan.weights.length !== stocks.length)
    return false;
  const ids = new Set(stocks.map((stock) => stock.assetId));
  const seen = new Set<string>();
  let total = 0;
  for (const weight of plan.weights) {
    if (!ids.has(weight.assetId) || seen.has(weight.assetId)) return false;
    if (!Number.isInteger(weight.weightPercent) || weight.weightPercent <= 0)
      return false;
    seen.add(weight.assetId);
    total += weight.weightPercent;
  }
  return total === TOTAL;
}

/** The plan's weights over the kept stocks only, renormalised to 100 within the bounds. */
export function keptWeights(
  plan: XCardBasketPlan,
  keep: readonly string[],
): XCardBasketWeight[] {
  const kept = plan.weights.filter((weight) => keep.includes(weight.assetId));
  const percents = boundedPercents(kept.map((weight) => weight.weightPercent));
  return kept.map((weight, index) => ({
    ...weight,
    weightPercent: percents[index],
  }));
}

/**
 * Splits `totalCents` by `weights` in whole cents, every leg at least `minCents`, the
 * legs adding up to exactly `totalCents`. A leg whose share falls under the minimum
 * gets the minimum and the rest is split among the others. Null when the amount can't
 * cover the minimum for every leg.
 */
export function splitCents(
  totalCents: number,
  weights: readonly number[],
  minCents: number,
): number[] | null {
  const n = weights.length;
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0 || n === 0)
    return null;
  if (totalCents < n * minCents) return null;
  const fixed = new Array<boolean>(n).fill(false);
  let cents: number[] = [];
  for (;;) {
    const free = weights
      .map((weight, index) => ({ weight: Math.max(weight, 0), index }))
      .filter(({ index }) => !fixed[index]);
    const left = totalCents - (n - free.length) * minCents;
    const freeWeight = free.reduce((total, { weight }) => total + weight, 0);
    cents = weights.map(() => minCents);
    const remainders: { index: number; remainder: number }[] = [];
    let assigned = 0;
    for (const { weight, index } of free) {
      // Integer maths: cents are whole numbers well inside the safe range.
      const numerator = freeWeight > 0 ? left * weight : left;
      const denominator = freeWeight > 0 ? freeWeight : free.length;
      cents[index] = Math.floor(numerator / denominator);
      remainders.push({ index, remainder: numerator % denominator });
      assigned += cents[index];
    }
    remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    for (let unit = 0; unit < left - assigned; unit += 1)
      cents[remainders[unit % remainders.length].index] += 1;
    const under = free.filter(({ index }) => cents[index] < minCents);
    if (!under.length) return cents;
    for (const { index } of under) fixed[index] = true;
  }
}
