import {
  checkExpiry,
  denyJob,
  InvalidMandateError,
  resolvePermissions,
  type JobCheck,
} from './mandate-rules';

const NOW = new Date('2026-12-12T12:00:00Z');

function check(over: Partial<JobCheck> = {}): JobCheck {
  return {
    now: NOW,
    mandate: { status: 'active', activeVersion: 2 },
    requestedVersion: 2,
    terms: {
      permissions: ['test', 'compare', 'start'],
      dailyInferenceMicros: 1_000_000n,
      dailyLossMicros: 5_000_000n,
      cadenceSeconds: 600,
      maxConcurrent: 2,
      expiresAt: new Date('2026-12-20T00:00:00Z'),
    },
    permission: 'start',
    estimateMicros: 0n,
    running: 0,
    inferenceTodayMicros: 0n,
    lossTodayMicros: 0n,
    lastStartedAt: null,
    ...over,
  };
}

describe('resolvePermissions', () => {
  it('defaults to research with only test and compare, even in paper mode', () => {
    // Catches inferring wider permissions (start, retire, live) from mode alone.
    expect(resolvePermissions(undefined, undefined)).toEqual({
      mode: 'research',
      permissions: ['test', 'compare'],
    });
    expect(resolvePermissions('paper', undefined).permissions).toEqual([
      'test',
      'compare',
    ]);
  });

  it('refuses start or retire on research and any unknown permission such as live', () => {
    expect(() => resolvePermissions('research', ['start'])).toThrow(
      InvalidMandateError,
    );
    expect(() => resolvePermissions(undefined, ['retire'])).toThrow(
      InvalidMandateError,
    );
    expect(() => resolvePermissions('paper', ['test', 'live'])).toThrow(
      /Unknown permission: live/,
    );
    expect(resolvePermissions('paper', ['retire', 'start', 'start'])).toEqual({
      mode: 'paper',
      permissions: ['start', 'retire'],
    });
  });
});

describe('checkExpiry', () => {
  it('accepts up to 90 days ahead and refuses the past or longer', () => {
    expect(() =>
      checkExpiry(new Date(NOW.getTime() + 90 * 86_400_000), NOW),
    ).not.toThrow();
    expect(() =>
      checkExpiry(new Date(NOW.getTime() + 90 * 86_400_000 + 1), NOW),
    ).toThrow(InvalidMandateError);
    expect(() => checkExpiry(NOW, NOW)).toThrow(InvalidMandateError);
    expect(() => checkExpiry(new Date('nope'), NOW)).toThrow(
      InvalidMandateError,
    );
  });
});

describe('denyJob', () => {
  it('lets a job inside every rule run', () => {
    expect(denyJob(check())).toBeNull();
  });

  it.each<[string, Partial<JobCheck>, string]>([
    ['a missing or foreign mandate', { mandate: null }, 'not_found'],
    [
      'a revoked mandate, before any budget check',
      {
        mandate: { status: 'revoked', activeVersion: 2 },
        running: 9,
      },
      'revoked',
    ],
    [
      'an unapproved mandate',
      { mandate: { status: 'pending', activeVersion: null } },
      'pending',
    ],
    [
      'a job prepared under an older version',
      { requestedVersion: 1 },
      'stale_version',
    ],
    ['a superseded version row', { terms: null }, 'stale_version'],
    [
      'an expired mandate, at the exact expiry instant',
      {
        terms: { ...check().terms!, expiresAt: NOW },
      },
      'expired',
    ],
    [
      'a permission the owner did not grant',
      { permission: 'retire' },
      'permission',
    ],
    ['no free slot', { running: 2 }, 'concurrency'],
    [
      'a start sooner than the cadence',
      { lastStartedAt: new Date(NOW.getTime() - 599_000) },
      'cadence',
    ],
    [
      'an estimate that would pass the inference cap by one micro',
      { inferenceTodayMicros: 400_000n, estimateMicros: 600_001n },
      'inference_budget',
    ],
    [
      'a job with no estimate once the inference cap is spent',
      { inferenceTodayMicros: 1_000_000n, estimateMicros: 0n },
      'inference_budget',
    ],
    [
      'a start after the loss cap was reached',
      { lossTodayMicros: 5_000_000n },
      'loss_budget',
    ],
  ])('denies %s', (_name, over, reason) => {
    expect(denyJob(check(over))).toBe(reason);
  });

  it('spends the inference cap exactly and lets research run past the loss cap', () => {
    // Catches an off-by-one on the cap and a loss cap that blocks research.
    expect(
      denyJob(
        check({ inferenceTodayMicros: 400_000n, estimateMicros: 600_000n }),
      ),
    ).toBeNull();
    expect(
      denyJob(check({ permission: 'test', lossTodayMicros: 9_000_000n })),
    ).toBeNull();
    expect(
      denyJob(check({ lastStartedAt: new Date(NOW.getTime() - 600_000) })),
    ).toBeNull();
  });
});
