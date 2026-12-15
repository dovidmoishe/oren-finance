import {
  asRawAmount,
  divideRounded,
  exactFraction,
  formatRaw,
  InvalidAmountError,
  parseUiAmount,
  positiveUiNumberToRaw,
  rawToUiNumberOrNaN,
  rawToUiNumber,
  uiNumberToRaw,
} from './amount';

describe('parseUiAmount', () => {
  it.each([
    ['1.5', 6, 1_500_000n],
    ['0', 6, 0n],
    ['0.000001', 6, 1n],
    ['.25', 2, 25n],
    ['7.', 2, 700n],
    ['  12.34  ', 2, 1234n],
    ['42', 0, 42n],
    ['0.123456789', 9, 123_456_789n],
  ])('parses %s at %i decimals', (value, decimals, expected) => {
    expect(parseUiAmount(value, decimals)).toBe(expected);
  });

  it('stays exact above 2^53', () => {
    expect(parseUiAmount('18446744073709.551615', 6)).toBe(
      18_446_744_073_709_551_615n,
    );
    expect(parseUiAmount('9007199254740993', 0)).toBe(9_007_199_254_740_993n);
  });

  it('rejects more fractional digits than the token has', () => {
    expect(() => parseUiAmount('0.0000001', 6)).toThrow(InvalidAmountError);
    expect(() => parseUiAmount('1.5', 0)).toThrow(/decimal places/);
  });

  it.each(['', ' ', '.', '-1', '+1', '1e6', '1,000', 'abc', '1.2.3', '0x10'])(
    'rejects %p',
    (value) => {
      expect(() => parseUiAmount(value, 6)).toThrow(InvalidAmountError);
    },
  );

  it('rejects invalid decimals', () => {
    expect(() => parseUiAmount('1', -1)).toThrow(/decimals/);
    expect(() => parseUiAmount('1', 1.5)).toThrow(/decimals/);
    expect(() => parseUiAmount('1', 256)).toThrow(/decimals/);
  });
});

describe('uiNumberToRaw', () => {
  it('rounds half up on the intended decimal, not the float product', () => {
    // 1.005 * 100 is 100.49999999999999 in floats; Math.round gave 100.
    expect(uiNumberToRaw(1.005, 2)).toBe(101n);
    expect(uiNumberToRaw(1.5, 6)).toBe(1_500_000n);
    expect(uiNumberToRaw(0.00528058, 6)).toBe(5281n);
    expect(uiNumberToRaw(0.00528044, 6)).toBe(5280n);
    expect(uiNumberToRaw(0.0000005, 6)).toBe(1n);
    expect(uiNumberToRaw(0.00000049, 6)).toBe(0n);
  });

  it('floors and ceils when asked', () => {
    expect(uiNumberToRaw(0.00528058, 6, 'floor')).toBe(5280n);
    expect(uiNumberToRaw(0.00528051, 6, 'ceil')).toBe(5281n);
    expect(uiNumberToRaw(0.528, 3, 'ceil')).toBe(528n);
    // 0.29 * 100 is 28.999999999999996 in floats; Math.floor gave 28.
    expect(uiNumberToRaw(0.29, 2, 'floor')).toBe(29n);
  });

  it('reads exponent forms exactly', () => {
    expect(uiNumberToRaw(1e-7, 9)).toBe(100n);
    expect(uiNumberToRaw(1.5e-7, 7)).toBe(2n);
    expect(uiNumberToRaw(1e-7, 9, 'floor')).toBe(100n);
    expect(uiNumberToRaw(1e21, 6)).toBe(10n ** 27n);
    expect(uiNumberToRaw(1.2345e21, 0)).toBe(1_234_500_000_000_000_000_000n);
  });

  it('handles zero, whole numbers and values above 2^53', () => {
    expect(uiNumberToRaw(0, 6)).toBe(0n);
    expect(uiNumberToRaw(-0, 6)).toBe(0n);
    expect(uiNumberToRaw(3, 0)).toBe(3n);
    expect(uiNumberToRaw(123_456_789_012, 9)).toBe(
      123_456_789_012_000_000_000n,
    );
  });

  it.each([-1, -1e-9, Number.NaN, Infinity, -Infinity])(
    'rejects %p',
    (value) => {
      expect(() => uiNumberToRaw(value, 6)).toThrow(InvalidAmountError);
    },
  );

  it('round-trips with rawToUiNumber for realistic precision', () => {
    for (const raw of [1n, 527_161n, 123_456_789n, 999_999_999_999n]) {
      expect(uiNumberToRaw(rawToUiNumber(raw, 8), 8)).toBe(raw);
    }
  });
});

describe('formatRaw', () => {
  it.each([
    [0n, 6, '0'],
    ['0', 0, '0'],
    [1n, 6, '0.000001'],
    ['1500000', 6, '1.5'],
    [1_000_000n, 6, '1'],
    [42n, 0, '42'],
    [-1_500_000n, 6, '-1.5'],
    [18_446_744_073_709_551_615n, 9, '18446744073.709551615'],
  ])('formats %p at %i decimals', (raw, decimals, expected) => {
    expect(formatRaw(raw, decimals)).toBe(expected);
  });

  it('rejects non-integer strings', () => {
    for (const bad of ['', '1.5', '1e6', ' 1', 'abc'])
      expect(() => formatRaw(bad, 6)).toThrow(InvalidAmountError);
  });
});

describe('rawToUiNumber', () => {
  it('returns the nearest number for display', () => {
    expect(rawToUiNumber('1000000', 6)).toBe(1);
    expect(rawToUiNumber(527_161n, 8)).toBe(0.00527161);
    expect(rawToUiNumber(0n, 6)).toBe(0);
    expect(rawToUiNumber(-25n, 2)).toBe(-0.25);
  });

  it('is lossy above 2^53, as documented', () => {
    expect(rawToUiNumber(9_007_199_254_740_993n, 0)).toBe(
      9_007_199_254_740_992,
    );
  });
});

describe('helpers', () => {
  it('brands only non-negative integers', () => {
    expect(asRawAmount('12')).toBe(12n);
    expect(() => asRawAmount(-1n)).toThrow(InvalidAmountError);
    expect(() => asRawAmount('1.0')).toThrow(InvalidAmountError);
  });

  it('exposes exact fractions of numbers', () => {
    expect(exactFraction(0.1)).toEqual({ numerator: 1n, denominator: 10n });
    expect(exactFraction(-2.5e-3)).toEqual({
      numerator: -25n,
      denominator: 10_000n,
    });
    expect(() => exactFraction(Number.NaN)).toThrow(InvalidAmountError);
  });

  it('divides with each rounding mode', () => {
    expect(divideRounded(7n, 2n, 'floor')).toBe(3n);
    expect(divideRounded(7n, 2n, 'half-up')).toBe(4n);
    expect(divideRounded(5n, 3n, 'half-up')).toBe(2n);
    expect(divideRounded(4n, 3n, 'half-up')).toBe(1n);
    expect(divideRounded(7n, 2n, 'ceil')).toBe(4n);
    expect(divideRounded(6n, 2n, 'ceil')).toBe(3n);
    expect(() => divideRounded(1n, 0n, 'floor')).toThrow(InvalidAmountError);
  });
});

describe('positiveUiNumberToRaw', () => {
  it('requires a positive amount but lets dust round to zero', () => {
    expect(positiveUiNumberToRaw(1.5, 6)).toBe(1_500_000n);
    expect(positiveUiNumberToRaw(1e-9, 6)).toBe(0n);
    for (const bad of [0, -1, Number.NaN, Infinity])
      expect(() => positiveUiNumberToRaw(bad, 6)).toThrow(
        'Amount must be a positive number',
      );
  });
});

describe('rawToUiNumberOrNaN', () => {
  it('treats a missing amount as zero and malformed input as NaN', () => {
    expect(rawToUiNumberOrNaN('2500000', 6)).toBe(2.5);
    expect(rawToUiNumberOrNaN(undefined, 6)).toBe(0);
    expect(rawToUiNumberOrNaN('12')).toBe(12);
    expect(rawToUiNumberOrNaN('1.5', 6)).toBeNaN();
    expect(rawToUiNumberOrNaN('7', -1)).toBeNaN();
  });
});
