import { createHash } from 'node:crypto';

/** Cards built from a pasted address. Not a Privy user, so owner routes never match it. */
export const WRAPPED_LOOKUP_OWNER = 'did:oren:wrapped-lookup';

/** Distinct wallets one client address may open in a rolling day. */
export const ADDRESS_LOOKUP_LIMIT = 3;

/** Rolling window for {@link ADDRESS_LOOKUP_LIMIT}. */
export const ADDRESS_LOOKUP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Pepper for local and test runs only. Production refuses lookups when
 * `GROWTH_HASH_KEY` is unset instead of falling back to this.
 */
export const LOOKUP_IP_PEPPER = 'oren-wrapped-address-lookup-dev';

/** How long a failed lookup card waits before another scan may start. */
export const LOOKUP_FAIL_COOLDOWN_MS = 10 * 60 * 1000;

/** Anonymous scans in one process. Separate from signed-in Wrapped builds. */
export const LOOKUP_MAX_ACTIVE_BUILDS = 1;

export const ADDRESS_LOOKUP_LIMIT_MESSAGE =
  "You've looked up enough wallets for now. You can open one you've already viewed, and another opens up as time passes.";

export interface AddressLookupEntry {
  wallet: string;
  seenAt: number;
}

/**
 * The value that is hashed for the limit. IPv4 is unchanged. IPv4-mapped IPv6 is
 * treated as IPv4. IPv6 is the network /64, so one household prefix is one bucket.
 */
export function lookupLimitKey(ip: string): string {
  const bare = ip.trim().toLowerCase();
  const mapped = bare.startsWith('::ffff:')
    ? bare.slice('::ffff:'.length)
    : bare;
  if (mapped.includes('.')) return mapped;
  const full = expandIPv6(mapped.split('%')[0] ?? mapped);
  if (!full) return mapped;
  return `${full.split(':').slice(0, 4).join(':')}::/64`;
}

function expandIPv6(value: string): string | undefined {
  if (!value.includes(':')) return undefined;
  const halves = value.split('::');
  if (halves.length > 2) return undefined;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 1 ? [] : halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && head.length !== 8) return undefined;
  const missing = 8 - head.length - tail.length;
  if (missing < 0) return undefined;
  const parts = [
    ...head,
    ...Array.from({ length: missing }, () => '0'),
    ...tail,
  ];
  if (parts.length !== 8) return undefined;
  if (parts.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return undefined;
  return parts.map((part) => part.padStart(4, '0')).join(':');
}

/** sha256 of the limit key. Callers pass the pepper; there is no production default. */
export function hashLookupIp(key: string, pepper: string): string {
  return createHash('sha256')
    .update(`wrapped-address-lookup\0${pepper}\0${key}`)
    .digest('hex');
}

/**
 * One step of the distinct-address limit. A wallet already inside the window is
 * refreshed and does not take a new slot. The fourth distinct wallet is refused,
 * and entries that have aged out of the window are dropped.
 */
export function claimAddressLookup(
  entries: readonly AddressLookupEntry[],
  wallet: string,
  now: number,
  windowMs = ADDRESS_LOOKUP_WINDOW_MS,
  limit = ADDRESS_LOOKUP_LIMIT,
): { allowed: boolean; entries: AddressLookupEntry[] } {
  const fresh = entries.filter(
    (entry) => entry.seenAt <= now && now - entry.seenAt < windowMs,
  );
  if (fresh.some((entry) => entry.wallet === wallet)) {
    return {
      allowed: true,
      entries: fresh.map((entry) =>
        entry.wallet === wallet ? { wallet, seenAt: now } : entry,
      ),
    };
  }
  if (fresh.length >= limit) return { allowed: false, entries: fresh };
  return {
    allowed: true,
    entries: [...fresh, { wallet, seenAt: now }],
  };
}
