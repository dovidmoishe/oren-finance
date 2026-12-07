import { exactFraction, rawToUiNumber } from '../common/amount';

/**
 * Token-2022 scaled UI amounts (used by xStocks): the share count users see is
 * raw / 10^decimals * multiplier. Converting shares to raw units without the
 * multiplier oversells, so a "sell all" asks for more raw units than the wallet
 * holds and fails simulation.
 */
export interface ScaledUiConfig {
  multiplier: number;
  newMultiplier?: number;
  /** Unix seconds when newMultiplier takes over. */
  newMultiplierEffectiveTimestamp?: number;
}

export function effectiveMultiplier(
  config: ScaledUiConfig | undefined,
  nowMs = Date.now(),
): number {
  if (!config) return 1;
  const next =
    config.newMultiplier !== undefined &&
    config.newMultiplierEffectiveTimestamp !== undefined &&
    nowMs / 1000 >= config.newMultiplierEffectiveTimestamp
      ? config.newMultiplier
      : config.multiplier;
  return validMultiplier(next) ? next : 1;
}

/** Raw stock units for a displayed share amount, rounded down so it never oversells. */
export function stockSharesToRaw(
  shares: number,
  decimals: number,
  multiplier = 1,
): bigint {
  if (!Number.isFinite(shares) || shares <= 0)
    throw new Error('Share amount must be positive');
  const amount = exactFraction(shares);
  const unscaled = amount.numerator * 10n ** BigInt(decimals);
  if (!validMultiplier(multiplier) || multiplier === 1) {
    const raw = unscaled / amount.denominator;
    if (raw <= 0n) throw new Error('Share amount is below the token precision');
    return raw;
  }
  // The shown share count is itself a float product of raw units and the
  // multiplier, so dividing back can land a hair under a whole unit. Allow a
  // millionth of a raw unit, as the float version did, and floor the rest.
  const scale = exactFraction(multiplier);
  const numerator = unscaled * scale.denominator;
  const denominator = amount.denominator * scale.numerator;
  const raw =
    (numerator * RAW_TOLERANCE + denominator) / (denominator * RAW_TOLERANCE);
  if (raw <= 0n) throw new Error('Share amount is below the token precision');
  return raw;
}

const RAW_TOLERANCE = 1_000_000n;

/** The share amount to quote so downstream raw conversion lands on `raw` exactly. */
export function rawToQuoteAmount(raw: bigint, decimals: number): number {
  return rawToUiNumber(raw, decimals);
}

export function parseScaledUiConfig(
  state: unknown,
): ScaledUiConfig | undefined {
  if (!state || typeof state !== 'object') return undefined;
  const value = state as Record<string, unknown>;
  const multiplier = Number(value.multiplier);
  if (!validMultiplier(multiplier)) return undefined;
  const newMultiplier = Number(value.newMultiplier);
  const timestamp = Number(value.newMultiplierEffectiveTimestamp);
  return {
    multiplier,
    ...(validMultiplier(newMultiplier) && Number.isFinite(timestamp)
      ? { newMultiplier, newMultiplierEffectiveTimestamp: timestamp }
      : {}),
  };
}

function validMultiplier(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value < 1_000_000
  );
}
