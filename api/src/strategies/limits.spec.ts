import {
  checkBuy,
  checkRun,
  defaultLimits,
  describeLimits,
  parseLimits,
  type BuyCheck,
} from './limits';

const buy = (over: Partial<BuyCheck> = {}): BuyCheck => ({
  asset: 'NVDA',
  usd: 1000,
  weightAfterPct: 10,
  roundTripBps: 75,
  costUsd: 7.5,
  costsLastYearUsd: 0,
  equityUsd: 10_000,
  ...over,
});

describe('run limits', () => {
  it('defaults to small yearly trading costs and the run assets', () => {
    const l = defaultLimits(['nvda', 'QQQ']);
    expect(l).toMatchObject({
      allowedAssets: ['NVDA', 'QQQ'],
      maxCostPctPerYear: 1,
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
    expect(() => parseLimits({ ...l, maxCostPctPerYear: 10 })).toThrow(
      /maxCostPctPerYear/,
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
    // 1% of $10,000 is $100 a year: $95 already spent plus $7.50 is over.
    expect(checkBuy(l, buy({ costsLastYearUsd: 95 }))).toMatchObject({
      rule: 'maxCostPctPerYear',
      reason:
        'trading costs over the last 12 months would reach $102.50, over your 1% budget ($100)',
    });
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
      'Trading costs allowed a year: 1% of the money',
      'Widest spread it may pay: 1.00% round trip',
    ]);
  });
});
