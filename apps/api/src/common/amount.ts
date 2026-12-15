/**
 * Exact conversions between on-chain base units and decimal amounts.
 *
 * Money moves in `bigint` base units. Anything that ends up in a
 * transaction, a limit or a comparison goes through the string and bigint
 * paths here, never through `x * 10 ** decimals` float math. The only lossy
 * function is `rawToUiNumber`, which is for display and for APIs that take a
 * JavaScript number.
 */

declare const rawAmountBrand: unique symbol;

/** A non-negative integer count of a token's base units. */
export type RawAmount = bigint & { readonly [rawAmountBrand]: true };

export type Rounding = 'floor' | 'ceil' | 'half-up';

/** Solana mint decimals are a u8; bigger values are a caller bug. */
const MAX_DECIMALS = 255;

export class InvalidAmountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidAmountError';
  }
}

function assertDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS)
    throw new InvalidAmountError(`Invalid token decimals: ${decimals}`);
}

function pow10(exponent: number): bigint {
  return 10n ** BigInt(exponent);
}

/** Brands a non-negative integer as base units. Accepts a bigint or a digit string. */
export function asRawAmount(value: bigint | string): RawAmount {
  const raw = typeof value === 'bigint' ? value : parseIntegerString(value);
  if (raw < 0n) throw new InvalidAmountError('Raw amount must not be negative');
  return raw as RawAmount;
}

function parseIntegerString(value: string): bigint {
  if (!/^-?\d+$/.test(value))
    throw new InvalidAmountError(`Invalid raw amount: "${value}"`);
  return BigInt(value);
}

/**
 * Parses a decimal amount a person or an API wrote, such as "12.5" or ".25",
 * into base units. Surrounding whitespace is ignored. Rejects negatives,
 * exponent notation, separators, and more fractional digits than the token
 * has, rather than rounding money the caller did not ask to round.
 */
export function parseUiAmount(value: string, decimals: number): RawAmount {
  assertDecimals(decimals);
  const match = /^(\d*)(?:\.(\d*))?$/.exec(value.trim());
  const whole = match?.[1] ?? '';
  const fraction = match?.[2] ?? '';
  if (!match || (whole === '' && fraction === ''))
    throw new InvalidAmountError(`Invalid amount: "${value}"`);
  if (fraction.length > decimals)
    throw new InvalidAmountError(
      `Amount "${value}" has more than ${decimals} decimal places`,
    );
  return asRawAmount(
    BigInt(whole || '0') * pow10(decimals) +
      BigInt(fraction.padEnd(decimals, '0') || '0'),
  );
}

/**
 * The exact value of a finite number's shortest round-trip decimal form
 * (what `String(n)` prints, including exponent forms like `1e-7`), as a
 * fraction. Use it to bring a number that came from JSON or a float
 * calculation into exact arithmetic.
 */
export function exactFraction(n: number): {
  numerator: bigint;
  denominator: bigint;
} {
  if (!Number.isFinite(n))
    throw new InvalidAmountError(`Amount must be finite, got ${n}`);
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n));
  if (!match) throw new InvalidAmountError(`Invalid amount: ${n}`);
  const [, sign, whole, fraction = '', exponentText = '0'] = match;
  const exponent = Number(exponentText) - fraction.length;
  let numerator = BigInt(whole + fraction);
  let denominator = 1n;
  if (exponent >= 0) numerator *= pow10(exponent);
  else denominator = pow10(-exponent);
  return { numerator: sign ? -numerator : numerator, denominator };
}

/** Divides non-negative bigints with the requested rounding. */
export function divideRounded(
  numerator: bigint,
  denominator: bigint,
  rounding: Rounding,
): bigint {
  if (numerator < 0n || denominator <= 0n)
    throw new InvalidAmountError('Rounded division needs non-negative values');
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (remainder === 0n || rounding === 'floor') return quotient;
  if (rounding === 'ceil') return quotient + 1n;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

/**
 * Base units for a decimal amount that arrives as a JavaScript number. The
 * number is read through its exact shortest decimal form, so 1.005 is
 * 1.005 rather than 1.00499999999999989…, and the result is rounded only
 * once, at the token's precision. `half-up` matches `Math.round` on the
 * intended decimal; `floor` never moves more than was asked. Zero gives 0n;
 * negatives, NaN and infinities throw.
 */
export function uiNumberToRaw(
  n: number,
  decimals: number,
  rounding: Rounding = 'half-up',
): RawAmount {
  assertDecimals(decimals);
  if (!Number.isFinite(n) || n < 0)
    throw new InvalidAmountError(
      `Amount must be a non-negative number, got ${n}`,
    );
  const { numerator, denominator } = exactFraction(n);
  return asRawAmount(
    divideRounded(numerator * pow10(decimals), denominator, rounding),
  );
}

/**
 * `uiNumberToRaw` for an amount someone asked to trade, which must be a
 * positive finite number. The result can still be 0n for dust below the
 * token's precision; callers that need units check that themselves.
 */
export function positiveUiNumberToRaw(
  n: number,
  decimals: number,
  rounding: Rounding = 'half-up',
): RawAmount {
  if (!Number.isFinite(n) || n <= 0)
    throw new InvalidAmountError('Amount must be a positive number');
  return uiNumberToRaw(n, decimals, rounding);
}

/**
 * The exact decimal string for base units, without trailing zeros
 * ("1500000", 6 → "1.5"; "0", 6 → "0"). Negative values keep their sign so
 * balance deltas format too.
 */
export function formatRaw(raw: bigint | string, decimals: number): string {
  assertDecimals(decimals);
  const value = typeof raw === 'bigint' ? raw : parseIntegerString(raw);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const scale = pow10(decimals);
  const whole = (abs / scale).toString();
  const fraction =
    decimals === 0
      ? ''
      : (abs % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  const text = fraction ? `${whole}.${fraction}` : whole;
  return negative && abs !== 0n ? `-${text}` : text;
}

/**
 * Base units as the nearest JavaScript number, for display and for APIs
 * that take numbers. Lossy beyond about 15 significant digits: never feed
 * the result back into a transaction amount or a money comparison.
 */
export function rawToUiNumber(raw: bigint | string, decimals: number): number {
  return Number(formatRaw(raw, decimals));
}

/**
 * `rawToUiNumber` for amounts read from an RPC response: a missing value is
 * 0, and malformed units or decimals give NaN so the caller can skip them
 * instead of showing a made-up zero. Display only.
 */
export function rawToUiNumberOrNaN(
  raw: string | undefined,
  decimals = 0,
): number {
  try {
    return rawToUiNumber(raw ?? '0', decimals);
  } catch (error) {
    if (error instanceof InvalidAmountError) return Number.NaN;
    throw error;
  }
}
