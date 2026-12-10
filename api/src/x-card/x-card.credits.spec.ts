import type { AppEnv } from '../config/env.schema';
import {
  crossedThresholds,
  passesDailyCap,
  readCostUnits,
  utcDayStart,
  XCreditMonitor,
} from './x-card.credits';
import type { RawAmount } from '../common/amount';
import type {
  CapCheck,
  XCreditRepository,
  XReadOwner,
} from './x-credit.repository';

describe('X spend estimates', () => {
  it('prices a read exactly in $0.0001 units', () => {
    expect(readCostUnits(1, 0)).toBe(100n);
    expect(readCostUnits(0, 3)).toBe(150n);
    expect(readCostUnits(1, 30)).toBe(1_600n);
  });

  it('crosses each alert threshold at its exact share of the budget', () => {
    const budget = 10_000n; // $1
    expect(crossedThresholds(4_999n, budget)).toEqual([]);
    expect(crossedThresholds(5_000n, budget)).toEqual([50]);
    expect(crossedThresholds(8_000n, budget)).toEqual([50, 80]);
    expect(crossedThresholds(9_500n, budget)).toEqual([50, 80, 95]);
    expect(crossedThresholds(1_000_000n, 0n)).toEqual([]);
  });

  it('stops a read that would pass the daily cap, and never when the cap is off', () => {
    const cap = 50_000n; // $5
    expect(passesDailyCap(48_400n, 1_600n, cap)).toBe(false); // lands on $5 exactly
    expect(passesDailyCap(48_401n, 1_600n, cap)).toBe(true);
    expect(passesDailyCap(10_000_000n, 1_600n, 0n)).toBe(false);
  });

  it('starts the day at midnight UTC', () => {
    expect(utcDayStart(new Date('2026-12-09T23:59:59-05:00'))).toEqual(
      new Date('2026-12-10T00:00:00Z'),
    );
  });
});

/** An in-memory credit repository; the Postgres one is covered by the integration spec. */
function monitor() {
  const alerts = new Set<string>();
  // What the atomic claim sees: the owner's reads and the day's spend.
  const day = { reads: 0, spent: 0n };
  const claim = (check: { dailyLimit?: number; fitsCap: CapCheck }) => {
    if (check.dailyLimit !== undefined && day.reads >= check.dailyLimit)
      return Promise.resolve({ refused: 'limit' });
    const spent = day.spent as RawAmount;
    if (!check.fitsCap(spent))
      return Promise.resolve({ refused: 'cap', spent });
    return Promise.resolve({ readId: 7 });
  };
  const repository = {
    startRead: jest.fn(
      (
        _owner: XReadOwner,
        check: { dailyLimit: number; usd: bigint; fitsCap: CapCheck },
      ) => claim(check),
    ),
    extendRead: jest.fn(
      (_readId: number, check: { usd: bigint; fitsCap: CapCheck }) =>
        claim(check),
    ),
    recordRead: jest.fn().mockResolvedValue(undefined),
    cancelRead: jest.fn().mockResolvedValue(undefined),
    readsSince: jest.fn().mockResolvedValue(0),
    spentSince: jest.fn().mockResolvedValue(0n),
    claimAlert: jest.fn((key: string) => {
      if (alerts.has(key)) return Promise.resolve(false);
      alerts.add(key);
      return Promise.resolve(true);
    }),
    releaseAlert: jest.fn((key: string) => {
      alerts.delete(key);
      return Promise.resolve();
    }),
  };
  const sent: string[] = [];
  const email = {
    sendEmail: jest.fn((message: { subject: string }) => {
      sent.push(message.subject);
      return Promise.resolve({});
    }),
  };
  const env = {
    X_CARD_CREDITS_USD: 1,
    X_CARD_DAILY_USD_CAP: 5,
    X_CARD_ALERT_EMAIL: 'ops@example.test',
  } as AppEnv;
  const credits = new XCreditMonitor(
    repository as unknown as XCreditRepository,
    email,
    env,
  );
  return { credits, repository, sent, email, env, day };
}

describe('XCreditMonitor recording and alerts', () => {
  const profile = { profiles: 1, posts: 0 };
  const posts = (n: number) => ({ profiles: 0, posts: n });

  it('replaces the estimate with the exact price of what X returned', async () => {
    const { credits, repository } = monitor();
    for (let i = 0; i < 100; i++) await credits.record(i, profile, profile);
    await credits.record(100, posts(30), posts(30));
    await credits.record(101, posts(12), posts(30));
    expect(repository.recordRead).toHaveBeenCalledTimes(102);
    expect(repository.recordRead).toHaveBeenCalledWith(3, 1, 0, '0');
    expect(repository.recordRead).toHaveBeenCalledWith(100, 0, 30, '0');
    // 18 posts fewer than estimated: $0.09 off.
    expect(repository.recordRead).toHaveBeenCalledWith(101, 0, 12, '-0.09');
  });

  it('takes the estimate off for parts X never billed', async () => {
    const { credits, repository } = monitor();
    await credits.release(1, posts(30));
    expect(repository.recordRead).toHaveBeenCalledWith(1, 0, 0, '-0.15');
    await credits.record(2, posts(0), posts(30));
    expect(repository.recordRead).toHaveBeenCalledWith(2, 0, 0, '-0.15');
  });

  it('records nothing when nothing changes', async () => {
    const { credits, repository } = monitor();
    await credits.release(1, { profiles: 0, posts: 0 });
    expect(repository.recordRead).not.toHaveBeenCalled();
  });

  it('never throws when spend cannot be recorded', async () => {
    const { credits, repository } = monitor();
    repository.recordRead.mockRejectedValue(new Error('db down'));
    await expect(credits.record(1, profile, profile)).resolves.toBeUndefined();
    expect(repository.spentSince).not.toHaveBeenCalled();
  });

  it('alerts once per threshold as recorded spend crosses it', async () => {
    const { credits, repository, sent } = monitor();
    repository.spentSince.mockResolvedValue(8_000n); // $0.80 of $1
    await credits.record(1, profile, profile);
    await credits.record(2, profile, profile);
    expect(sent).toEqual([
      'Oren X cards: 50% of X credits used',
      'Oren X cards: 80% of X credits used',
    ]);
  });

  it('alerts once a day when X refuses the token', async () => {
    const { credits, sent } = monitor();
    await credits.authFailed(401);
    await credits.authFailed(403);
    expect(sent).toEqual(['Oren X cards: X refused the API token']);
  });

  it('keeps an alert due when no address is set, and sends it once one is', async () => {
    const { credits, repository, sent, env } = monitor();
    env.X_CARD_ALERT_EMAIL = undefined;
    await credits.exhausted();
    expect(sent).toEqual([]);
    expect(repository.claimAlert).not.toHaveBeenCalled();
    env.X_CARD_ALERT_EMAIL = 'ops@example.test';
    await credits.exhausted();
    await credits.exhausted();
    expect(sent).toEqual(['Oren X cards: X is out of credits']);
  });

  it('keeps an alert due when every email fails, and sends it on the next try', async () => {
    const { credits, sent, email } = monitor();
    email.sendEmail.mockRejectedValueOnce(new Error('smtp down'));
    await credits.authFailed(401);
    expect(sent).toEqual([]);
    await credits.authFailed(401);
    await credits.authFailed(401);
    expect(sent).toEqual(['Oren X cards: X refused the API token']);
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });

  it('keeps an alert sent when one of several addresses fails', async () => {
    const { credits, email, env } = monitor();
    env.X_CARD_ALERT_EMAIL = 'a@example.test, b@example.test';
    email.sendEmail.mockRejectedValueOnce(new Error('bounced'));
    await credits.exhausted();
    await credits.exhausted();
    expect(email.sendEmail).toHaveBeenCalledTimes(2);
  });
});

describe('XCreditMonitor daily read checks', () => {
  const owner = { privyUserId: 'did:privy:1', xUserId: '42' };
  const now = new Date('2026-12-09T15:00:00Z');
  const midnight = new Date('2026-12-09T00:00:00Z');

  it("starts a read with its estimate when the account and the day's spend have room", async () => {
    const { credits, repository, day } = monitor();
    day.spent = 48_400n; // $4.84 + $0.16 = $5
    await expect(credits.startRead(owner, 1, 30, 2, now)).resolves.toEqual({
      readId: 7,
    });
    const [calledOwner, check] = repository.startRead.mock.calls[0];
    expect(calledOwner).toEqual(owner);
    expect(check).toMatchObject({
      since: midnight,
      dailyLimit: 2,
      usd: 1_600n,
    });
  });

  it('alerts on credit thresholds as soon as a read is estimated', async () => {
    const { credits, repository, sent } = monitor();
    repository.spentSince.mockResolvedValue(5_000n); // $0.50 of $1, estimates included
    await credits.startRead(owner, 1, 30, 2, now);
    expect(sent).toEqual(['Oren X cards: 50% of X credits used']);
  });

  it("refuses the account's third paid read of the UTC day", async () => {
    const { credits, day } = monitor();
    day.reads = 2;
    await expect(credits.startRead(owner, 1, 30, 2, now)).resolves.toEqual({
      refused: 'limit',
    });
  });

  it('refuses a read past the daily cap and alerts once a day', async () => {
    const { credits, repository, sent, day } = monitor();
    day.spent = 48_401n;
    for (let i = 0; i < 3; i++)
      await expect(credits.startRead(owner, 1, 30, 2, now)).resolves.toEqual({
        refused: 'cap',
      });
    expect(sent).toEqual(['Oren X cards: daily X spend cap reached']);
    expect(repository.claimAlert).toHaveBeenCalledWith('daily-cap:2026-12-09');
    // The next UTC day is a new alert.
    await credits.startRead(owner, 1, 30, 2, new Date('2026-12-10T01:00:00Z'));
    expect(sent).toHaveLength(2);
  });

  it('prices only the posts when the profile is already read', async () => {
    const { credits, day } = monitor();
    day.spent = 48_500n; // $4.85 + $0.15 = $5
    await expect(credits.startRead(owner, 0, 30, 2, now)).resolves.toEqual({
      readId: 7,
    });
  });

  it('extends a started read under the cap, without counting a daily slot', async () => {
    const { credits, repository, day } = monitor();
    day.reads = 2;
    day.spent = 48_500n;
    await expect(credits.extendRead(7, 0, 30, now)).resolves.toEqual({
      readId: 7,
    });
    expect(repository.extendRead.mock.calls[0][0]).toBe(7);
    expect(repository.extendRead.mock.calls[0][1]).toMatchObject({
      since: midnight,
      usd: 1_500n,
    });
    day.spent = 48_501n;
    await expect(credits.extendRead(7, 0, 30, now)).resolves.toEqual({
      refused: 'cap',
    });
    repository.extendRead.mockResolvedValueOnce({ refused: 'missing' });
    await expect(credits.extendRead(7, 0, 30, now)).resolves.toEqual({
      refused: 'missing',
    });
  });

  it('has no spend stop when the cap is 0', async () => {
    const { credits, env, day } = monitor();
    env.X_CARD_DAILY_USD_CAP = 0;
    day.spent = 10_000_000n;
    await expect(credits.startRead(owner, 1, 30, 2, now)).resolves.toEqual({
      readId: 7,
    });
  });

  it('refuses the read when the checks fail, and never throws', async () => {
    const { credits, repository } = monitor();
    repository.startRead.mockRejectedValue(new Error('db down'));
    await expect(credits.startRead(owner, 1, 30, 2, now)).resolves.toEqual({
      refused: 'error',
    });
    repository.cancelRead.mockRejectedValue(new Error('db down'));
    await expect(credits.cancelRead(7)).resolves.toBeUndefined();
  });
});
