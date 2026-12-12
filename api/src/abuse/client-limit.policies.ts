/** Work the shared client limiter guards. Add an action here with its policy. */
export type ClientLimitAction =
  'x-card-read' | 'x-card-interests' | 'x-card-optout';

/**
 * How much one client may do in a rolling window. Each number is a separate
 * bucket; a request is admitted only when every bucket it falls in has room.
 */
export interface ClientLimitPolicy {
  action: ClientLimitAction;
  windowMs: number;
  /** Per IPv4 address or IPv6 /64, whatever headers the requests carried. */
  perNetwork: number;
  /** Per `x-oren-device` id. */
  perDevice: number;
  /** Per `x-oren-fp` fingerprint, and per fingerprint + agent pair. */
  perFingerprint: number;
  /** Per network, for requests with neither a device nor a fingerprint header. */
  perNetworkWithoutDevice: number;
}

const DAY = 24 * 60 * 60_000;

export const CLIENT_LIMIT_POLICIES: Record<
  ClientLimitAction,
  ClientLimitPolicy
> = {
  // A new paid X read (profile + posts) for a typed username.
  'x-card-read': {
    action: 'x-card-read',
    windowMs: DAY,
    perNetwork: 6,
    perDevice: 3,
    perFingerprint: 3,
    perNetworkWithoutDevice: 2,
  },
  // Interests cards cost nothing to make but are free to spam.
  'x-card-interests': {
    action: 'x-card-interests',
    windowMs: DAY,
    perNetwork: 20,
    perDevice: 10,
    perFingerprint: 10,
    perNetworkWithoutDevice: 5,
  },
  // Opting a handle out of cards: free, but each one deletes cards, so keep it rare.
  'x-card-optout': {
    action: 'x-card-optout',
    windowMs: DAY,
    perNetwork: 10,
    perDevice: 5,
    perFingerprint: 5,
    perNetworkWithoutDevice: 3,
  },
};

/** How long a hit can matter to any policy; older rows are pruned. */
export function longestClientLimitWindowMs(
  policies: Record<string, ClientLimitPolicy> = CLIENT_LIMIT_POLICIES,
): number {
  return Math.max(...Object.values(policies).map((policy) => policy.windowMs));
}
