import {
  checkBuy,
  checkRun,
  defaultLimits,
  describeLimits,
  parseLimits,
  storedLimits,
  type BuyCheck,
} from './limits';

const buy = (over: Partial<BuyCheck> = {}): BuyCheck => ({
  asset: 'NVDA',
  usd: 1000,
  weightAfterPct: 10,
  roundTripBps: 75,
  ...over,
});

describe('run limits', () => {
  it('defaults to the run assets and a 1% spread cap', () => {
    const l = defaultLimits(['nvda', 'QQQ']);
    expect(l).toMatchObject({
      allowedAssets: ['NVDA', 'QQQ'],
      maxRoundTripBps: 100,
      maxDrawdownPct: 25,
      maxDailyLossPct: null,
    });
    expect(parseLimits(l, ['NVDA'])).toEqual(l);
  });

  it('refuses unknown fields, out-of-range values and assets the run trades but the limits do not allow', () => {
    const l = defaultLimits(['NVDA']);
    expect(() => parseLimits({ ...l, leverage: 2 })).toThrow(
      'unknown limit leverage',
    );
    expect(() => parseLimits({ ...l, maxRoundTripBps: 900 })).toThrow(
      /maxRoundTripBps/,
    );
    expect(() => parseLimits({ ...l, allowedAssets: ['nvda'] })).toThrow(
      /a ticker such as NVDA/,
    );
    expect(() => parseLimits(l, ['NVDA', 'TSLA'])).toThrow(
      'the run trades TSLA, which the limits do not allow',
    );
  });

  it('checks each buy in a fixed order with plain reasons', () => {
    const l = {
      ...defaultLimits(['NVDA']),
      maxOrderUsd: 2000,
      maxPositionPct: 50,
    };
    expect(checkBuy(l, buy())).toEqual({ ok: true });
    expect(checkBuy(l, buy({ asset: 'TSLA' }))).toMatchObject({
      rule: 'allowedAssets',
    });
    expect(checkBuy(l, buy({ usd: 2500 }))).toMatchObject({
      rule: 'maxOrderUsd',
      reason: 'the buy of $2,500 is over your $2,000 order limit',
    });
    expect(checkBuy(l, buy({ weightAfterPct: 60 }))).toMatchObject({
      rule: 'maxPositionPct',
      reason: 'NVDA would be 60.0% of the money, over your 50% limit',
    });
    expect(checkBuy(l, buy({ roundTripBps: 140 }))).toMatchObject({
      rule: 'maxRoundTripBps',
      reason:
        'the quoted spread on NVDA was 1.40%, wider than your 1.00% limit',
    });
    expect(checkBuy(l, buy({ roundTripBps: null }))).toMatchObject({
      rule: 'maxRoundTripBps',
    });
  });

  // Runs saved with the trading-cost budget still hold `maxCostPctPerYear`.
  it('reads limits stored with the retired trading-cost budget, without it', () => {
    const l = defaultLimits(['NVDA']);
    const stored = { ...l, maxCostPctPerYear: 1 };
    expect(parseLimits(stored, ['NVDA'])).toEqual(l);
    expect(storedLimits(stored)).toEqual(l);
    // Only the retired field is let through; other unknown fields still fail.
    expect(() => parseLimits({ ...stored, leverage: 2 })).toThrow(
      'unknown limit leverage',
    );
  });

  it('stops a run at the drawdown and one-day limits', () => {
    const l = {
      ...defaultLimits(['NVDA']),
      maxDrawdownPct: 20,
      maxDailyLossPct: 5,
    };
    expect(
      checkRun(l, { equityUsd: 9000, peakUsd: 10_000, previousCloseUsd: 9200 }),
    ).toBeNull();
    expect(
      checkRun(l, { equityUsd: 7900, peakUsd: 10_000, previousCloseUsd: 8000 }),
    ).toEqual({
      rule: 'maxDrawdownPct',
      cause: 'down 21.0% from its peak of $10,000, at your 20% limit',
    });
    expect(
      checkRun(l, {
        equityUsd: 9400,
        peakUsd: 10_000,
        previousCloseUsd: 10_000,
      }),
    ).toEqual({
      rule: 'maxDailyLossPct',
      cause: 'down 6.0% since the last close, at your 5% one-day limit',
    });
  });

  it('describes every limit in one line', () => {
    expect(describeLimits(defaultLimits(['NVDA']))).toEqual([
      'Assets it may buy: NVDA',
      'Most of the money in one asset: 100%',
      'Largest single buy: $10,000',
      'Stop after a fall from the peak of: 25%',
      'Stop after a one-day fall of: no one-day limit',
      'Widest spread it may pay: 1.00% round trip',
    ]);
  });
});
