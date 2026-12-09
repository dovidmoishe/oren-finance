import { createHash } from 'node:crypto';

/** Cards built from a pasted address. Not a Privy user, so owner routes never match it. */
export const WRAPPED_LOOKUP_OWNER = 'did:oren:wrapped-lookup';

/** Distinct wallets one client address may open in a rolling day. */
export const ADDRESS_LOOKUP_LIMIT = 3;

/** Rolling window for {@link ADDRESS_LOOKUP_LIMIT}. */
export const ADDRESS_LOOKUP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Fallback pepper when `GROWTH_HASH_KEY` is unset. The lookup table stores this hash,
 * never the raw address. A configured growth key makes the hash unlinkable from source.
 */
export const LOOKUP_IP_PEPPER = 'oren-wrapped-address-lookup-v1';

export const ADDRESS_LOOKUP_LIMIT_MESSAGE =
  "You've looked up 3 different wallets in the last 24 hours. You can open those again anytime. A new wallet opens up as each one passes a day.";

export interface AddressLookupEntry {
  wallet: string;
  seenAt: number;
}

/** sha256 of the client address. The same IP and pepper always hash the same way. */
export function hashLookupIp(ip: string, pepper = LOOKUP_IP_PEPPER): string {
  return createHash('sha256')
    .update(`wrapped-address-lookup\0${pepper}\0${ip}`)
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
