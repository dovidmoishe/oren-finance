import { createHash } from 'node:crypto';
export { lookupLimitKey } from '../common/rate-limit';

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
