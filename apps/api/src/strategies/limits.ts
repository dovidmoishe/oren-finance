import { z } from 'zod';
import type { RunLimitsDoc } from '../../types/strategies';

/**
 * A run's limits: a declarative document the user approves and the server
 * enforces before every order. Strategies never read it. Unknown fields are
 * refused, so a limit can never be silently ignored; the one exception is a
 * retired limit (see `RETIRED_LIMITS`), dropped so stored runs still read.
 *
 * Two kinds of rules:
 * - Order rules are checked before each buy. A sell is never blocked: it
 *   only lowers risk, and a limit must not trap money in a position.
 * - Run rules are checked after every mark. Breaking one stops the run with
 *   a `limit` hold and sells everything; only new limits the user approves
 *   lift it.
 */

export const LIMITS_VERSION = 1;

/**
 * Limits that no longer exist. Runs stored before they were removed still
 * carry them, and older clients may still send them, so they are dropped on
 * read instead of refused. `maxCostPctPerYear` was the trading-cost budget.
 */
const RETIRED_LIMITS = ['maxCostPctPerYear'] as const;

const ticker = z
  .string()
  .regex(/^[A-Z][A-Z0-9.]{0,9}$/, 'a ticker such as NVDA');

const strictLimitsSchema = z
  .object({
    version: z.literal(LIMITS_VERSION),
    /** Only these assets may be bought. */
    allowedAssets: z.array(ticker).min(1).max(30),
    /** Largest share of the money in one asset after a buy, in percent. */
    maxPositionPct: z.number().min(1).max(100),
    /** Largest single buy, in USD. */
    maxOrderUsd: z.number().min(1).max(1_000_000),
    /** Fall from the run's peak value that stops the run, in percent. */
    maxDrawdownPct: z.number().min(2).max(90),
    /** Fall since the previous trading day's close that stops the run, in percent; null for none. */
    maxDailyLossPct: z.number().min(1).max(50).nullable(),
    /** Widest quoted spread (buy then sell, at the quotes alone) a buy may accept, in basis points. */
    maxRoundTripBps: z.number().int().min(10).max(500),
  })
  .strict();

const dropRetired = (input: unknown) => {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return input;
  const rest: Record<string, unknown> = { ...input };
  for (const field of RETIRED_LIMITS) delete rest[field];
  return rest;
};

export const runLimitsSchema = z.preprocess(dropRetired, strictLimitsSchema);

export type RunLimits = z.infer<typeof strictLimitsSchema>;

/** A stored run's limits without retired fields, for responses. */
export function storedLimits(
  doc: RunLimitsDoc & { maxCostPctPerYear?: number },
): RunLimitsDoc {
  const { maxCostPctPerYear, ...limits } = doc;
  return limits;
}

/** Plain labels for the card, the form and explanations. */
export const LIMIT_LABELS: Record<
  Exclude<keyof RunLimits, 'version'>,
  string
> = {
  allowedAssets: 'Assets it may buy',
  maxPositionPct: 'Most of the money in one asset',
  maxOrderUsd: 'Largest single buy',
  maxDrawdownPct: 'Stop after a fall from the peak of',
  maxDailyLossPct: 'Stop after a one-day fall of',
  maxRoundTripBps: 'Widest spread it may pay',
};

export function defaultLimits(
  assets: string[],
  startingUsd = 10_000,
): RunLimits {
  return {
    version: LIMITS_VERSION,
    allowedAssets: [...new Set(assets.map((a) => a.toUpperCase()))],
    maxPositionPct: 100,
    maxOrderUsd: startingUsd,
    maxDrawdownPct: 25,
    maxDailyLossPct: null,
    maxRoundTripBps: 100,
  };
}

export class LimitsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LimitsError';
  }
}

/** Parses a limits document, refusing unknown fields and out-of-range values with plain reasons. */
export function parseLimits(input: unknown, runAssets?: string[]): RunLimits {
  const parsed = runLimitsSchema.safeParse(input);
  if (!parsed.success)
    throw new LimitsError(
      parsed.error.issues
        .map((i) =>
          i.code === 'unrecognized_keys'
            ? `unknown limit ${i.keys.join(', ')}`
            : `${i.path.join('.') || 'limits'}: ${i.message}`,
        )
        .join('; '),
    );
  const limits = {
    ...parsed.data,
    allowedAssets: [...new Set(parsed.data.allowedAssets)],
  };
  if (runAssets) {
    const missing = runAssets
      .map((a) => a.toUpperCase())
      .filter((a) => !limits.allowedAssets.includes(a));
    if (missing.length)
      throw new LimitsError(
        `the run trades ${missing.join(', ')}, which the limits do not allow`,
      );
  }
  return limits;
}

export interface BuyCheck {
  asset: string;
  usd: number;
  /** Share of the money in this asset after the buy, in percent. */
  weightAfterPct: number;
  /** Quoted round trip (buy then sell) for this size, in basis points; null when unknown. */
  roundTripBps: number | null;
}

export type LimitVerdict =
  { ok: true } | { ok: false; rule: keyof RunLimits; reason: string };

const usd = (v: number) => {
  const digits = v < 1000 && !Number.isInteger(v) ? 2 : 0;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

/** Checks one buy against the limits. Callers size buys within the caps first; this is the last word. */
export function checkBuy(limits: RunLimits, b: BuyCheck): LimitVerdict {
  if (!limits.allowedAssets.includes(b.asset))
    return {
      ok: false,
      rule: 'allowedAssets',
      reason: `${b.asset} is not among the assets your limits allow`,
    };
  if (b.usd > limits.maxOrderUsd + 0.005)
    return {
      ok: false,
      rule: 'maxOrderUsd',
      reason: `the buy of ${usd(b.usd)} is over your ${usd(limits.maxOrderUsd)} order limit`,
    };
  if (b.weightAfterPct > limits.maxPositionPct + 0.05)
    return {
      ok: false,
      rule: 'maxPositionPct',
      reason: `${b.asset} would be ${b.weightAfterPct.toFixed(1)}% of the money, over your ${limits.maxPositionPct}% limit`,
    };
  if (b.roundTripBps === null)
    return {
      ok: false,
      rule: 'maxRoundTripBps',
      reason: `no quote for ${b.asset} could be priced both ways`,
    };
  if (b.roundTripBps > limits.maxRoundTripBps)
    return {
      ok: false,
      rule: 'maxRoundTripBps',
      reason: `the quoted spread on ${b.asset} was ${(b.roundTripBps / 100).toFixed(2)}%, wider than your ${(limits.maxRoundTripBps / 100).toFixed(2)}% limit`,
    };
  return { ok: true };
}

/** Checks the run's value after a mark. Returns the cause of a stop, or null. */
export function checkRun(
  limits: RunLimits,
  v: { equityUsd: number; peakUsd: number; previousCloseUsd: number | null },
): { rule: keyof RunLimits; cause: string } | null {
  const drop =
    v.peakUsd > 0 ? (100 * (v.peakUsd - v.equityUsd)) / v.peakUsd : 0;
  if (drop >= limits.maxDrawdownPct)
    return {
      rule: 'maxDrawdownPct',
      cause: `down ${drop.toFixed(1)}% from its peak of ${usd(v.peakUsd)}, at your ${limits.maxDrawdownPct}% limit`,
    };
  if (limits.maxDailyLossPct !== null && v.previousCloseUsd) {
    const day = (100 * (v.previousCloseUsd - v.equityUsd)) / v.previousCloseUsd;
    if (day >= limits.maxDailyLossPct)
      return {
        rule: 'maxDailyLossPct',
        cause: `down ${day.toFixed(1)}% since the last close, at your ${limits.maxDailyLossPct}% one-day limit`,
      };
  }
  return null;
}

/** One line per limit, for the card and the run page. */
export function describeLimits(limits: RunLimits): string[] {
  return [
    `${LIMIT_LABELS.allowedAssets}: ${limits.allowedAssets.join(', ')}`,
    `${LIMIT_LABELS.maxPositionPct}: ${limits.maxPositionPct}%`,
    `${LIMIT_LABELS.maxOrderUsd}: ${usd(limits.maxOrderUsd)}`,
    `${LIMIT_LABELS.maxDrawdownPct}: ${limits.maxDrawdownPct}%`,
    `${LIMIT_LABELS.maxDailyLossPct}: ${limits.maxDailyLossPct === null ? 'no one-day limit' : `${limits.maxDailyLossPct}%`}`,
    `${LIMIT_LABELS.maxRoundTripBps}: ${(limits.maxRoundTripBps / 100).toFixed(2)}% round trip`,
  ];
}
