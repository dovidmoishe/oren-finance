import {
  dailySummary,
  explainChange,
  explainFill,
  explainHold,
  explainLimitStop,
  explainSkip,
  nextChange,
} from './explain';

const check = (pass: boolean, value = 650.99) => ({
  id: 'index_above_average',
  label: 'QQQ above its 200-day average',
  value,
  threshold: 682.56,
  pass,
});
const off = { targets: {}, checks: [check(false)] };
const on = { targets: { QQQ: 1 }, checks: [check(true, 690.12)] };

describe('explanations', () => {
  it('explains the first decision, a change and nothing for an unchanged one', () => {
    expect(explainChange(null, off)).toBe(
      'First decision: targets all cash. Not met: QQQ above its 200-day average (650.99 vs 682.56).',
    );
    expect(explainChange(off, on)).toBe(
      'Now targets QQQ 100%, from all cash. Changed: QQQ above its 200-day average (690.12 vs 682.56) is now met.',
    );
    expect(explainChange(on, { ...on, checks: [check(true, 700)] })).toBeNull();
  });

  it('says what would change a position next, from the checks', () => {
    expect(nextChange('QQQ', off)).toBe(
      'It buys back once QQQ above its 200-day average is met.',
    );
    expect(nextChange('QQQ', on)).toBe(
      'It sells if QQQ above its 200-day average stops being true.',
    );
  });

  it('explains fills, skips, stops and the day', () => {
    expect(
      explainFill(
        {
          side: 'sell',
          asset: 'QQQ',
          usd: 9812.4,
          shares: 15.1,
          cause: 'target',
        },
        off,
      ),
    ).toBe(
      'Sold 15.1 QQQ for $9,812. The strategy targets QQQ at 0%: QQQ above its 200-day average (650.99 vs 682.56). It buys back once QQQ above its 200-day average is met.',
    );
    expect(
      explainFill(
        {
          side: 'buy',
          asset: 'QQQ',
          usd: 2500,
          shares: 3.6,
          roundTripBps: 72,
          cause: 'target',
          cappedBy: 'your 25% position limit',
        },
        on,
      ),
    ).toBe(
      'Bought 3.6 QQQ for $2,500. The strategy targets QQQ at 100%: QQQ above its 200-day average (690.12 vs 682.56). Smaller than the target: your 25% position limit. Quoted round trip 0.72%. It sells if QQQ above its 200-day average stops being true.',
    );
    expect(
      explainSkip({
        side: 'buy',
        asset: 'NVDA',
        usd: 812.5,
        reason:
          'the quoted spread on NVDA was 1.40%, wider than your 1.00% limit',
      }),
    ).toBe(
      'Skipped buying $812.50 of NVDA: the quoted spread on NVDA was 1.40%, wider than your 1.00% limit. It tries again at the next decision.',
    );
    expect(
      explainLimitStop(
        'down 26.0% from its peak of $10,000, at your 25% limit',
        ['QQQ for $7,400'],
      ),
    ).toBe(
      'Stopped at a limit: down 26.0% from its peak of $10,000, at your 25% limit. Sold QQQ for $7,400; the money is in cash. It restarts only with new limits you approve.',
    );
    expect(
      dailySummary({
        day: '2026-12-01',
        equityUsd: 10_050,
        previousUsd: 10_000,
        startingUsd: 10_000,
        weights: { QQQ: 0.98 },
        fills: 1,
        skips: 0,
      }),
    ).toBe(
      '2026-12-01: worth $10,050 (+0.50% on the day), holding QQQ 98%, rest in cash. 1 trade.',
    );
  });

  it('explains a quiet day from holdings, flipped checks and the band', () => {
    expect(explainHold(off, on, { QQQ: 1 }, ['QQQ'], 2)).toBe(
      'Held QQQ 100%. Met: QQQ above its 200-day average (690.12 vs 682.56). Since the last session: QQQ above its 200-day average is now met. It sells if QQQ above its 200-day average stops being true.',
    );
    expect(
      explainHold(
        on,
        { targets: { QQQ: 1 }, checks: on.checks },
        { QQQ: 0.99 },
        ['QQQ'],
        2,
      ),
    ).toBe(
      'Held QQQ 99%, rest in cash. Met: QQQ above its 200-day average (690.12 vs 682.56). It targets QQQ 100%; the gap was under 2% of the money, so it did not trade. It sells if QQQ above its 200-day average stops being true.',
    );
    expect(explainHold(null, off, {}, ['QQQ'], 2)).toBe(
      'Stayed in cash. Not met: QQQ above its 200-day average (650.99 vs 682.56). It buys back once QQQ above its 200-day average is met.',
    );
  });
});
