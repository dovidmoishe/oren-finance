import { hashClientValue, type ClientIdentity } from './client-identity';
import type { ClientLimitPolicy } from './client-limit.policies';

/** The bucket families a request can count against. Stored as the key prefix. */
export type ClientLimitBucketKind = 'net' | 'nodev' | 'dev' | 'fp' | 'fpa';

/** One bucket one request counts against: `key` is `<kind>:<hmac hex>`. */
export interface ClientLimitBucket {
  kind: ClientLimitBucketKind;
  key: string;
  limit: number;
}

/**
 * The buckets one request counts against under `policy`:
 * - `net` (perNetwork) always, so random headers per request never help.
 * - `dev` (perDevice) when the device header was valid.
 * - `fp` (perFingerprint) and `fpa`, the fingerprint + agent pair
 *   (perFingerprint), when the fingerprint header was valid.
 * - `nodev` (perNetworkWithoutDevice) when neither header was valid. It is
 *   charged in addition to `net`, not instead of it: headerless requests then
 *   use up the network's shared budget too, so a script cannot add its
 *   headerless allowance on top of what browsers on the same network used.
 *
 * Identity values are already HMACs; the composite pair is hashed again under
 * the same secret so no key is a concatenation an observer could split.
 */
export function clientLimitBuckets(
  policy: ClientLimitPolicy,
  identity: ClientIdentity,
  secret: string,
): ClientLimitBucket[] {
  const buckets: ClientLimitBucket[] = [
    { kind: 'net', key: `net:${identity.network}`, limit: policy.perNetwork },
  ];
  if (identity.device)
    buckets.push({
      kind: 'dev',
      key: `dev:${identity.device}`,
      limit: policy.perDevice,
    });
  if (identity.fingerprint) {
    buckets.push({
      kind: 'fp',
      key: `fp:${identity.fingerprint}`,
      limit: policy.perFingerprint,
    });
    buckets.push({
      kind: 'fpa',
      key: `fpa:${hashClientValue(secret, 'fingerprint|agent', `${identity.fingerprint}|${identity.agent}`)}`,
      limit: policy.perFingerprint,
    });
  }
  if (!identity.device && !identity.fingerprint)
    buckets.push({
      kind: 'nodev',
      key: `nodev:${identity.network}`,
      limit: policy.perNetworkWithoutDevice,
    });
  return buckets;
}

export interface ClientLimitHit {
  key: string;
  /** Epoch milliseconds. */
  at: number;
}

export type ClientLimitDecision =
  | { ok: true }
  | { ok: false; retryAfterSeconds: number; kind: ClientLimitBucketKind };

/**
 * Whether one more hit fits every bucket, given the hits already recorded.
 * When it doesn't, the wait is until every full bucket has a free slot (the
 * request needs all of them), reported with the bucket that frees last.
 */
export function decideClientLimit(
  buckets: ClientLimitBucket[],
  hits: ClientLimitHit[],
  windowMs: number,
  now: number,
): ClientLimitDecision {
  const since = now - windowMs;
  let blocked: { until: number; kind: ClientLimitBucketKind } | undefined;
  for (const bucket of buckets) {
    const times = hits
      .filter((hit) => hit.key === bucket.key && hit.at > since)
      .map((hit) => hit.at)
      .sort((a, b) => a - b);
    if (times.length < bucket.limit) continue;
    // The oldest hit that must leave the window for the count to drop below the limit.
    const oldest = times[times.length - bucket.limit];
    const until =
      bucket.limit > 0 && oldest !== undefined
        ? oldest + windowMs
        : now + windowMs;
    if (!blocked || until > blocked.until)
      blocked = { until, kind: bucket.kind };
  }
  if (!blocked) return { ok: true };
  return {
    ok: false,
    retryAfterSeconds: Math.max(1, Math.ceil((blocked.until - now) / 1000)),
    kind: blocked.kind,
  };
}
