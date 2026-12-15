import type { ClientIdentity } from './client-identity';
import {
  clientLimitBuckets,
  decideClientLimit,
  type ClientLimitBucket,
} from './client-limit.buckets';
import {
  CLIENT_LIMIT_POLICIES,
  longestClientLimitWindowMs,
} from './client-limit.policies';

const SECRET = 'test-client-limit-secret-0123456789abcdef';
const hex = (c: string) => c.repeat(64);
const read = CLIENT_LIMIT_POLICIES['x-card-read'];

const full: ClientIdentity = {
  network: hex('1'),
  device: hex('2'),
  fingerprint: hex('3'),
  agent: hex('4'),
};

describe('client limit policies', () => {
  it('holds the card values from the spec', () => {
    expect(CLIENT_LIMIT_POLICIES).toEqual({
      'x-card-read': {
        action: 'x-card-read',
        windowMs: 86_400_000,
        perNetwork: 6,
        perDevice: 3,
        perFingerprint: 3,
        perNetworkWithoutDevice: 2,
      },
      'x-card-interests': {
        action: 'x-card-interests',
        windowMs: 86_400_000,
        perNetwork: 20,
        perDevice: 10,
        perFingerprint: 10,
        perNetworkWithoutDevice: 5,
      },
      'x-card-optout': {
        action: 'x-card-optout',
        windowMs: 86_400_000,
        perNetwork: 10,
        perDevice: 5,
        perFingerprint: 5,
        perNetworkWithoutDevice: 3,
      },
    });
    expect(longestClientLimitWindowMs()).toBe(86_400_000);
  });
});

describe('clientLimitBuckets', () => {
  it('uses network, device, fingerprint and fingerprint + agent when both headers came', () => {
    const buckets = clientLimitBuckets(read, full, SECRET);
    expect(buckets.map((b) => [b.kind, b.limit])).toEqual([
      ['net', 6],
      ['dev', 3],
      ['fp', 3],
      ['fpa', 3],
    ]);
    expect(buckets[0].key).toBe(`net:${hex('1')}`);
    for (const bucket of buckets)
      expect(bucket.key).toMatch(/^[a-z]{1,16}:[0-9a-f]{64}$/);
  });

  it('hashes the fingerprint + agent pair instead of concatenating it', () => {
    const [, , , pair] = clientLimitBuckets(read, full, SECRET);
    expect(pair.key).not.toContain(hex('3'));
    expect(pair.key).not.toContain(hex('4'));
    const otherAgent = clientLimitBuckets(
      read,
      { ...full, agent: hex('5') },
      SECRET,
    )[3];
    expect(otherAgent.key).not.toBe(pair.key);
  });

  it('adds the stricter nodev bucket on top of the network one without either header', () => {
    const buckets = clientLimitBuckets(
      read,
      { network: hex('1'), agent: hex('4') },
      SECRET,
    );
    expect(buckets.map((b) => [b.kind, b.key, b.limit])).toEqual([
      ['net', `net:${hex('1')}`, 6],
      ['nodev', `nodev:${hex('1')}`, 2],
    ]);
  });

  it('skips nodev when only one of the headers came', () => {
    const deviceOnly = clientLimitBuckets(
      read,
      { network: hex('1'), device: hex('2'), agent: hex('4') },
      SECRET,
    );
    expect(deviceOnly.map((b) => b.kind)).toEqual(['net', 'dev']);
    const fpOnly = clientLimitBuckets(
      read,
      { network: hex('1'), fingerprint: hex('3'), agent: hex('4') },
      SECRET,
    );
    expect(fpOnly.map((b) => b.kind)).toEqual(['net', 'fp', 'fpa']);
  });
});

describe('decideClientLimit', () => {
  const window = 1_000_000;
  const now = 10_000_000;
  const buckets: ClientLimitBucket[] = [
    { kind: 'net', key: 'net:a', limit: 3 },
    { kind: 'dev', key: 'dev:b', limit: 2 },
  ];

  it('admits while every bucket has room', () => {
    expect(
      decideClientLimit(
        buckets,
        [
          { key: 'net:a', at: now - 10 },
          { key: 'dev:b', at: now - 10 },
        ],
        window,
        now,
      ),
    ).toEqual({ ok: true });
  });

  it('refuses when any one bucket is full', () => {
    const decision = decideClientLimit(
      buckets,
      [
        { key: 'dev:b', at: now - 500_000 },
        { key: 'dev:b', at: now - 100_000 },
      ],
      window,
      now,
    );
    // The older of the two hits leaves the window in 500 s.
    expect(decision).toEqual({
      ok: false,
      retryAfterSeconds: 500,
      kind: 'dev',
    });
  });

  it('waits for the full bucket that frees last', () => {
    const decision = decideClientLimit(
      buckets,
      [
        { key: 'net:a', at: now - 900_000 },
        { key: 'net:a', at: now - 800_000 },
        { key: 'net:a', at: now - 700_000 },
        { key: 'dev:b', at: now - 400_000 },
        { key: 'dev:b', at: now - 300_000 },
      ],
      window,
      now,
    );
    expect(decision).toEqual({
      ok: false,
      retryAfterSeconds: 600,
      kind: 'dev',
    });
  });

  it('ignores hits outside the window and other keys', () => {
    expect(
      decideClientLimit(
        buckets,
        [
          { key: 'dev:b', at: now - window },
          { key: 'dev:b', at: now - window - 1 },
          { key: 'dev:other', at: now },
          { key: 'dev:other', at: now },
        ],
        window,
        now,
      ),
    ).toEqual({ ok: true });
  });

  it('never asks for less than one second', () => {
    const decision = decideClientLimit(
      [{ kind: 'net', key: 'net:a', limit: 1 }],
      [{ key: 'net:a', at: now - window + 1 }],
      window,
      now,
    );
    expect(decision).toMatchObject({ ok: false, retryAfterSeconds: 1 });
  });
});
