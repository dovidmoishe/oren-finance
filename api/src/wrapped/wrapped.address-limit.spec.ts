import {
  ADDRESS_LOOKUP_LIMIT,
  ADDRESS_LOOKUP_WINDOW_MS,
  claimAddressLookup,
  hashLookupIp,
  LOOKUP_IP_PEPPER,
  lookupLimitKey,
  type AddressLookupEntry,
} from './wrapped.address-limit';

const DAY = ADDRESS_LOOKUP_WINDOW_MS;

describe('lookupLimitKey', () => {
  it('buckets an IPv6 address by its /64 and leaves IPv4 alone', () => {
    expect(lookupLimitKey('2001:db8:1:2::1')).toBe(
      lookupLimitKey('2001:db8:1:2::abcd'),
    );
    expect(lookupLimitKey('2001:db8:1:2::1')).toBe('2001:0db8:0001:0002::/64');
    expect(lookupLimitKey('2001:db8:1:3::1')).not.toBe(
      lookupLimitKey('2001:db8:1:2::1'),
    );
    expect(lookupLimitKey('203.0.113.8')).toBe('203.0.113.8');
    expect(lookupLimitKey('::ffff:203.0.113.8')).toBe('203.0.113.8');
    expect(
      hashLookupIp(lookupLimitKey('2001:db8:1:2::1'), LOOKUP_IP_PEPPER),
    ).toBe(
      hashLookupIp(lookupLimitKey('2001:DB8:1:2::abcd'), LOOKUP_IP_PEPPER),
    );
  });
});

describe('hashLookupIp', () => {
  it('stores a stable hash, not the address', () => {
    const hash = hashLookupIp('203.0.113.8', LOOKUP_IP_PEPPER);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe('203.0.113.8');
    expect(hash).toBe(hashLookupIp('203.0.113.8', LOOKUP_IP_PEPPER));
    expect(hash).not.toBe(hashLookupIp('203.0.113.9', LOOKUP_IP_PEPPER));
    expect(hash).not.toBe(hashLookupIp('203.0.113.8', 'other-pepper'));
  });
});

describe('claimAddressLookup', () => {
  function take(entries: AddressLookupEntry[], wallet: string, now: number) {
    return claimAddressLookup(entries, wallet, now);
  }

  it('allows three distinct wallets and refuses the fourth', () => {
    let entries: AddressLookupEntry[] = [];
    for (const wallet of ['A', 'B', 'C']) {
      const next = take(entries, wallet, 1_000);
      expect(next.allowed).toBe(true);
      entries = next.entries;
    }
    expect(entries).toHaveLength(ADDRESS_LOOKUP_LIMIT);
    const denied = take(entries, 'D', 2_000);
    expect(denied.allowed).toBe(false);
    expect(denied.entries.map((entry) => entry.wallet)).toEqual([
      'A',
      'B',
      'C',
    ]);
  });

  it('does not spend another slot when the same wallet is opened again', () => {
    let entries: AddressLookupEntry[] = [];
    for (const wallet of ['A', 'B', 'C']) {
      entries = take(entries, wallet, 1_000).entries;
    }
    const again = take(entries, 'A', 5_000);
    expect(again.allowed).toBe(true);
    expect(again.entries).toHaveLength(3);
    expect(again.entries.find((entry) => entry.wallet === 'A')?.seenAt).toBe(
      5_000,
    );
    expect(take(again.entries, 'D', 5_000).allowed).toBe(false);
  });

  it('frees a slot once that wallet ages out of the rolling day', () => {
    const entries: AddressLookupEntry[] = [
      { wallet: 'A', seenAt: 0 },
      { wallet: 'B', seenAt: DAY / 2 },
      { wallet: 'C', seenAt: DAY / 2 },
    ];
    expect(take(entries, 'D', DAY - 1).allowed).toBe(false);

    const reset = take(entries, 'D', DAY);
    expect(reset.allowed).toBe(true);
    expect(reset.entries.map((entry) => entry.wallet).sort()).toEqual([
      'B',
      'C',
      'D',
    ]);

    const allAged = take(
      [
        { wallet: 'A', seenAt: 0 },
        { wallet: 'B', seenAt: 0 },
        { wallet: 'C', seenAt: 0 },
      ],
      'D',
      DAY,
    );
    expect(allAged.allowed).toBe(true);
    expect(allAged.entries).toEqual([{ wallet: 'D', seenAt: DAY }]);
  });
});
