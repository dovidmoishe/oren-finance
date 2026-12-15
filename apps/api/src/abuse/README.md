# Shared client limiter

`ClientLimitModule` stops one person from burning work that costs Oren money
per request, on routes anyone can call without signing in. Its first user is
the X stock card, where each new card reads X's paid API for a typed username.

## What it protects against

- A visitor making card after card from one browser: the device id and the
  fingerprint buckets catch them, even when they hop between VPNs.
- A script that skips or randomises the headers: every request still counts
  against its network (IPv4 address, or IPv6 /64), and requests with neither
  header count against a smaller `nodev` bucket for that network as well.
- Clearing localStorage: the fingerprint and the fingerprint + agent pair
  still match.

## What it can't stop

A determined attacker who rotates residential IPs and fresh browser profiles
(new device id, new fingerprint, new network every few requests) gets the
per-network allowance each time. The limiter raises the cost of abuse; the hard
backstop for paid work stays the provider spend cap (for the card,
`X_CARD_DAILY_USD_CAP`). Keep one.

## Signals

| Bucket  | Source                                                                 | Limit                     |
| ------- | ---------------------------------------------------------------------- | ------------------------- |
| `net`   | `lookupLimitKey(clientIp(req))`: IPv4, or IPv6 /64                     | `perNetwork`, always      |
| `dev`   | `x-oren-device`, `^[A-Za-z0-9_-]{16,64}$`, a random id in localStorage | `perDevice`               |
| `fp`    | `x-oren-fp`, `^[a-f0-9]{64}$`, SHA-256 of stable browser signals       | `perFingerprint`          |
| `fpa`   | fingerprint + agent (User-Agent, Accept-Language, `sec-ch-ua-platform`, `sec-ch-ua-mobile`) | `perFingerprint` |
| `nodev` | the network, when neither header is valid                              | `perNetworkWithoutDevice`, on top of `net` |

A request is admitted only when every bucket it falls in has room; it then
records one hit in each. Invalid headers count as absent.

Every value is HMAC-SHA256'd with `CLIENT_LIMIT_SECRET` inside
`readClientIdentity`, before it is used as a key. Raw IPs, device ids and
fingerprints are never stored (the table's CHECK only accepts `<kind>:<hex>`)
and never logged: refusals log the action, the bucket kind and the wait only.
Rotating the secret resets every window.

## Storage

`client_limit_hits` (migration 0053): one row per bucket charged. `take`
counts and inserts in one transaction under
`pg_advisory_xact_lock(hashtextextended('client-limit:' || action, 0))`, so
concurrent requests cannot both take the last slot. On refusal,
`retryAfterSeconds` is when every full bucket has a free slot again. The
`client-limit-prune` job deletes rows older than the longest policy window
every hour.

## Adopting it

Add a policy to `client-limit.policies.ts`, import `ClientLimitModule` in your
module, then pick one:

- **Decorator**, when every request costs: `@ClientLimit('<action>')` on the
  route or controller. Over the limit it answers 429 with `Retry-After`.
- **Service**, when only some requests cost (cache hits are free): take right
  before the paid call and release when it turned out free.

```ts
@Public() // Signed-out visitors make cards; ClientLimiter bounds the paid reads.
@Post()
async create(@Body() body: CreateDto, @RequestClient() client: ClientIdentity) {
  const cached = await this.cards.fresh(body.username);
  if (cached) return cached; // free: never charged
  const charge = await this.limiter.take('x-card-read', client);
  if (!charge.ok) return { status: 'limited', retryAfterSeconds: charge.retryAfterSeconds };
  const result = await this.cards.readAndBuild(body.username);
  if (result.unbilled) await this.limiter.release(charge.ticket); // never throws
  return result;
}
```

The per-IP request buckets in `common/rate-limit.ts` still apply in front of
this; keep one for each adopted route so free lookups can't be enumerated fast.

## Candidates to adopt next (not adopted yet)

- `POST /api/waitlist` and `/api/waitlist/confirm`: each sign-up can send an
  email. Today only the per-IP `waitlist` bucket.
- `POST /api/wrapped/address`: each pasted-address scan reads up to thousands
  of transactions from the RPC. Today a per-IP bucket, an hourly global scan
  budget and a per-IP-hash address list (`wrapped.address-limit.ts`).
- `POST /api/execution/quote`, `/basket`, `/limit-order` (public): paid
  quote providers; today the shared per-IP `providers` bucket.
- `GET /api/portfolio/:wallet` and `GET /api/markets/trending|opportunities`
  (public): provider reads per call.
- `POST /api/x-card/:id/action`: the public share-click counter, to keep
  counts honest rather than to save money.
