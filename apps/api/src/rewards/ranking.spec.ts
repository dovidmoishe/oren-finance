import {
  type Candidate,
  meetsThresholds,
  settlementDecision,
  settlementDue,
  weekOf,
} from './ranking';

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    owner: `user-${Math.random()}`,
    wallet: `wallet-${Math.random()}`,
    mint: 'mint',
    ticker: 'TEST',
    volume: '50.00000000',
    trades: 2,
    fills: [],
    eligible: true,
    review_reason: null,
    shared_wallet: false,
    buy_and_sell: false,
    rapid_reversal: false,
    ...overrides,
  };
}

describe('weekly ranking rules', () => {
  it('starts weeks on Monday 00:00 UTC', () => {
    expect(weekOf(new Date('2026-12-06T23:59:59Z')).toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
    expect(weekOf(new Date('2026-12-07T00:00:00Z')).toISOString()).toBe(
      '2026-12-07T00:00:00.000Z',
    );
  });

  it('needs $50 and two orders from an attributed account, exactly at the boundary', () => {
    expect(meetsThresholds(candidate())).toBe(true);
    expect(meetsThresholds(candidate({ volume: '49.99999999' }))).toBe(false);
    expect(meetsThresholds(candidate({ trades: 1 }))).toBe(false);
    expect(meetsThresholds(candidate({ owner: null }))).toBe(false);
  });

  it('settles only after the grace period', () => {
    const week = new Date('2026-11-30T00:00:00Z');
    expect(settlementDue(week, Date.parse('2026-12-07T00:14:59Z'))).toBe(false);
    expect(settlementDue(week, Date.parse('2026-12-07T00:15:00Z'))).toBe(true);
  });

  it('waits for review, skips exclusions and keeps the top ten', () => {
    expect(settlementDecision([candidate({ eligible: null })])).toEqual({
      settle: false,
      reason: 'Waiting for eligibility review',
    });
    const shared = candidate();
    expect(
      settlementDecision([shared, candidate({ wallet: shared.wallet })]),
    ).toEqual({
      settle: false,
      reason: 'Waiting for shared payout wallet review',
    });
    const report = [
      candidate({ eligible: false }),
      ...Array.from({ length: 11 }, () => candidate()),
    ];
    const decision = settlementDecision(report);
    expect(decision.settle && decision.winners).toEqual(report.slice(1, 11));
  });
});
