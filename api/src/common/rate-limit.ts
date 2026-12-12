import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

/**
 * In-memory sliding-window limiter. The API runs as a single instance behind
 * Caddy, so process memory is the shared state; restart resets the windows.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    readonly limit: number,
    readonly windowMs: number,
    private readonly maxKeys = 50_000,
  ) {}

  /** Records a hit and returns 0, or the seconds to wait when over the limit. */
  hit(key: string, now = Date.now()): number {
    const since = now - this.windowMs;
    const recent = (this.hits.get(key) ?? []).filter((time) => time > since);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return Math.max(1, Math.ceil((recent[0] + this.windowMs - now) / 1000));
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > this.maxKeys) this.sweep(since);
    return 0;
  }

  /** Takes back this key's latest hit, for an attempt that turned out to cost nothing. */
  release(key: string): void {
    const times = this.hits.get(key);
    if (times?.length) times.pop();
  }

  private sweep(since: number) {
    for (const [key, times] of this.hits) {
      if (!times.length || times[times.length - 1] <= since)
        this.hits.delete(key);
    }
    // Still full of active keys: drop the oldest entries rather than grow.
    for (const key of this.hits.keys()) {
      if (this.hits.size <= this.maxKeys) break;
      this.hits.delete(key);
    }
  }
}

export function tooManyRequests(
  retryAfter: number,
  response?: { setHeader?: (name: string, value: string) => void },
): HttpException {
  response?.setHeader?.('Retry-After', String(retryAfter));
  return new HttpException(
    {
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      message: 'Too many requests. Try again shortly.',
      error: 'RATE_LIMITED',
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

interface RateRule {
  name: string;
  matches: (method: string, path: string) => boolean;
  limiter: SlidingWindowLimiter;
}

const MINUTE = 60_000;

/** Shared by direct provider HTTP routes and paid tool calls inside one agent turn. */
export const PROVIDER_REQUESTS_PER_MINUTE = 60;
const post = (paths: string[]) => (method: string, path: string) =>
  method === 'POST' && paths.includes(path);
const getMatching = (pattern: RegExp) => (method: string, path: string) =>
  method === 'GET' && pattern.test(path);

/**
 * Per-IP limits. LLM and paid-provider routes get tight buckets; everything
 * under /api shares a generous default so normal browsing never trips it.
 */
export function defaultRateRules(): RateRule[] {
  return [
    {
      name: 'news-feed',
      matches: getMatching(/^\/api\/news\/(trending|for-you)$/),
      limiter: new SlidingWindowLimiter(15, MINUTE),
    },
    {
      name: 'agent',
      matches: post([
        '/api/agent/message',
        '/api/agent/message/stream',
        '/api/agent/transcribe',
      ]),
      limiter: new SlidingWindowLimiter(20, MINUTE),
    },
    {
      name: 'providers',
      matches: (method, path) =>
        post([
          '/api/execution/quote',
          '/api/me/paper-runs',
          '/api/me/strategy-runs',
          '/api/execution/basket',
          '/api/execution/limit-order',
          '/api/social/copy-portfolio/prepare',
        ])(method, path) ||
        getMatching(
          /^\/api\/(portfolio\/[^/]+|stocks\/[^/]+\/(news|analysis|chart)|signals\/[^/]+|research\/.+|markets\/(trending|opportunities))$/,
        )(method, path),
      limiter: new SlidingWindowLimiter(PROVIDER_REQUESTS_PER_MINUTE, MINUTE),
    },
    {
      // Each sign-up can send an email, so keep it well below the default.
      name: 'waitlist',
      matches: post(['/api/waitlist', '/api/waitlist/confirm']),
      limiter: new SlidingWindowLimiter(5, 10 * MINUTE),
    },
    {
      // Forwarded to Gloam's endpoints on their Helius key. One balance sync
      // is about ten calls, so this leaves room for normal use only.
      name: 'private-balance',
      matches: (_method, path) => path.startsWith('/api/solana/'),
      limiter: new SlidingWindowLimiter(240, MINUTE),
    },
    {
      // Each Wrapped build reads up to thousands of transactions from the RPC.
      name: 'wrapped',
      matches: post(['/api/wrapped']),
      limiter: new SlidingWindowLimiter(10, 10 * MINUTE),
    },
    {
      // Pasted-address scans. Not the signed-in POST /api/wrapped bucket.
      name: 'wrapped-address',
      matches: post(['/api/wrapped/address']),
      limiter: new SlidingWindowLimiter(6, 10 * MINUTE),
    },
    {
      // Status polls for a lookup token. The wallet is not in this path.
      name: 'wrapped-address-read',
      matches: getMatching(/^\/api\/wrapped\/address\/[^/]+$/),
      limiter: new SlidingWindowLimiter(60, MINUTE),
    },
    {
      // Public X card making by typed username. Most answers are cached cards that
      // cost nothing, but this keeps anyone from walking through handles quickly;
      // paid X reads are also held back by the client limiter (api/src/abuse).
      name: 'x-card-create',
      matches: post(['/api/x-card', '/api/x-card/interests']),
      limiter: new SlidingWindowLimiter(30, 10 * MINUTE),
    },
    {
      // Public share-click counter on X cards: a real visitor clicks a handful of times.
      name: 'x-card-action',
      matches: (method, path) =>
        method === 'POST' && /^\/api\/x-card\/[^/]+\/action$/.test(path),
      limiter: new SlidingWindowLimiter(20, 10 * MINUTE),
    },
    {
      // Opting an X handle out of cards. The client limiter (`x-card-optout`) also
      // bounds each device and network per day.
      name: 'x-card-optout',
      matches: post(['/api/x-card/opt-out']),
      limiter: new SlidingWindowLimiter(10, 10 * MINUTE),
    },
    {
      // The public card wall: a visitor scrolling loads a page every few seconds.
      name: 'x-card-wall',
      matches: getMatching(/^\/api\/x-card\/wall$/),
      limiter: new SlidingWindowLimiter(120, MINUTE),
    },
    {
      // Building a basket from an X card checks each stock with the token provider.
      // Signed-in only; XCardBasketService also caps each account per hour.
      name: 'x-card-basket',
      matches: (method, path) =>
        method === 'POST' && /^\/api\/x-card\/[^/]+\/basket$/.test(path),
      limiter: new SlidingWindowLimiter(20, 10 * MINUTE),
    },
    {
      name: 'default',
      matches: (_method, path) => path.startsWith('/api/'),
      limiter: new SlidingWindowLimiter(600, MINUTE),
    },
  ];
}

/** Client address as Express resolves it; behind Caddy `trust proxy` is set. */
export function clientIp(request: {
  ip?: string;
  socket?: { remoteAddress?: string };
}): string {
  return request.ip || request.socket?.remoteAddress || 'unknown';
}

/**
 * Address used as a rate-limit key. IPv4 is unchanged. IPv4-mapped IPv6 counts as
 * IPv4. IPv6 keeps the network /64, so one prefix is one bucket.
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

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly rules = defaultRateRules();

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<{
      method: string;
      path: string;
      ip?: string;
      socket?: { remoteAddress?: string };
    }>();
    if (request.method === 'OPTIONS') return true;
    // Express matches routes case-insensitively, so bucket on the lowercased
    // path or /API/WaitList would reach the handler without hitting a bucket.
    const path = request.path.toLowerCase().replace(/\/+$/, '');
    if (path.startsWith('/api/health')) return true;
    const ip = lookupLimitKey(clientIp(request));
    // A request counts against every bucket it falls in, specific first.
    for (const rule of this.rules) {
      if (!rule.matches(request.method, path)) continue;
      const retryAfter = rule.limiter.hit(`${rule.name}:${ip}`);
      if (retryAfter)
        throw tooManyRequests(
          retryAfter,
          http.getResponse<{ setHeader?: (n: string, v: string) => void }>(),
        );
    }
    return true;
  }
}

/**
 * Paid provider work started by an agent tool. Keyed by the wallet the request
 * already proved, so one chat cannot spend another wallet's minute. This is
 * separate from the per-message IP cap and the daily wallet cap.
 */
@Injectable()
export class PaidProviderToolBudget {
  private readonly calls = new SlidingWindowLimiter(
    PROVIDER_REQUESTS_PER_MINUTE,
    MINUTE,
  );

  assertAllowed(walletAddress: string) {
    const retryAfter = this.calls.hit(walletAddress);
    if (retryAfter) throw tooManyRequests(retryAfter);
  }
}

export interface AgentAllowance {
  /** Weighted units per rolling day. */
  limit: number;
  used: number;
  remaining: number;
  /** When the oldest spend in the window drops out, or null when nothing is spent. */
  resetsAt: Date | null;
}

/**
 * Daily agent allowance per authenticated wallet, in weighted units over a
 * rolling day. Each message spends its chat model's weight (Fast 1, larger
 * models more). Checked only after the caller proves wallet ownership, so
 * nobody can spend another wallet's allowance.
 */
@Injectable()
export class AgentUsageLimit {
  readonly limit = 200;
  private readonly windowMs = 24 * 60 * MINUTE;
  private readonly maxKeys = 50_000;
  private readonly spends = new Map<string, { at: number; weight: number }[]>();

  assertAllowed(
    walletAddress: string,
    response?: { setHeader?: (name: string, value: string) => void },
    weight = 1,
    now = Date.now(),
  ) {
    const recent = this.recent(walletAddress, now);
    const used = recent.reduce((sum, spend) => sum + spend.weight, 0);
    if (used + weight > this.limit) {
      // Wait until enough of the oldest spends leave the window to fit this one.
      let freed = 0;
      let until = now + this.windowMs;
      for (const spend of recent) {
        freed += spend.weight;
        if (used - freed + weight <= this.limit) {
          until = spend.at + this.windowMs;
          break;
        }
      }
      throw tooManyRequests(
        Math.max(1, Math.ceil((until - now) / 1000)),
        response,
      );
    }
    recent.push({ at: now, weight });
    this.spends.set(walletAddress, recent);
    if (this.spends.size > this.maxKeys) this.sweep(now);
  }

  status(walletAddress: string, now = Date.now()): AgentAllowance {
    const recent = this.recent(walletAddress, now);
    const used = recent.reduce((sum, spend) => sum + spend.weight, 0);
    return {
      limit: this.limit,
      used,
      remaining: Math.max(0, this.limit - used),
      resetsAt: recent[0] ? new Date(recent[0].at + this.windowMs) : null,
    };
  }

  private recent(walletAddress: string, now: number) {
    const since = now - this.windowMs;
    return (this.spends.get(walletAddress) ?? []).filter(
      (spend) => spend.at > since,
    );
  }

  private sweep(now: number) {
    const since = now - this.windowMs;
    for (const [key, spends] of this.spends) {
      if (!spends.length || spends[spends.length - 1].at <= since)
        this.spends.delete(key);
    }
    for (const key of this.spends.keys()) {
      if (this.spends.size <= this.maxKeys) break;
      this.spends.delete(key);
    }
  }
}
