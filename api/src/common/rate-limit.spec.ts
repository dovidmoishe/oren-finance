import { HttpException } from '@nestjs/common';
import {
  AgentUsageLimit,
  RateLimitGuard,
  SlidingWindowLimiter,
  clientIp,
} from './rate-limit';

function context(method: string, path: string, ip = '203.0.113.5') {
  const response = { setHeader: jest.fn() };
  return {
    response,
    ctx: {
      switchToHttp: () => ({
        getRequest: () => ({ method, path, ip }),
        getResponse: () => response,
      }),
    } as never,
  };
}

function status(error: unknown) {
  return (error as HttpException).getStatus();
}

describe('SlidingWindowLimiter', () => {
  it('allows up to the limit, then reports the wait until a slot frees', () => {
    const limiter = new SlidingWindowLimiter(2, 10_000);
    expect(limiter.hit('k', 1_000)).toBe(0);
    expect(limiter.hit('k', 2_000)).toBe(0);
    expect(limiter.hit('k', 3_000)).toBe(8);
    expect(limiter.hit('k', 11_001)).toBe(0);
  });

  it('frees a slot when the latest hit is released', () => {
    const limiter = new SlidingWindowLimiter(1, 10_000);
    expect(limiter.hit('k', 0)).toBe(0);
    limiter.release('k');
    limiter.release('unknown');
    expect(limiter.hit('k', 1)).toBe(0);
    expect(limiter.hit('k', 2)).toBeGreaterThan(0);
  });

  it('keeps keys independent', () => {
    const limiter = new SlidingWindowLimiter(1, 10_000);
    expect(limiter.hit('a', 0)).toBe(0);
    expect(limiter.hit('a', 1)).toBeGreaterThan(0);
    expect(limiter.hit('b', 1)).toBe(0);
  });

  it('bounds memory under many distinct keys', () => {
    const limiter = new SlidingWindowLimiter(1, 10_000, 100);
    for (let i = 0; i < 1_000; i++) limiter.hit(`ip-${i}`, i);
    expect(
      (limiter as unknown as { hits: Map<string, number[]> }).hits.size,
    ).toBeLessThanOrEqual(101);
  });
});

describe('RateLimitGuard', () => {
  it('counts public portfolio reads against the shared paid-provider bucket', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 60; i++)
      guard.canActivate(context('GET', '/api/portfolio/wallet').ctx);
    expect(() =>
      guard.canActivate(context('POST', '/api/execution/quote').ctx),
    ).toThrow(HttpException);
  });
  it('throttles public X card share clicks per address, across cards', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 20; i++)
      guard.canActivate(context('POST', `/api/x-card/card${i}/action`).ctx);
    expect(() =>
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/action').ctx),
    ).toThrow(HttpException);
    // Reading the card is not part of the click bucket.
    expect(
      guard.canActivate(context('GET', '/api/x-card/abcdefghijkl').ctx),
    ).toBe(true);
  });
  it('throttles X card baskets per address in their own bucket', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 20; i++)
      guard.canActivate(context('POST', `/api/x-card/card${i}/basket`).ctx);
    expect(() =>
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/basket').ctx),
    ).toThrow(HttpException);
    // Share clicks have their own bucket.
    expect(
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/action').ctx),
    ).toBe(true);
  });
  it('throttles public X card making per address, posts and interests together', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 20; i++)
      guard.canActivate(context('POST', '/api/x-card').ctx);
    for (let i = 0; i < 10; i++)
      guard.canActivate(context('POST', '/api/x-card/interests').ctx);
    const refused = context('POST', '/api/x-card');
    let error: unknown;
    try {
      guard.canActivate(refused.ctx);
    } catch (caught) {
      error = caught;
    }
    expect(status(error)).toBe(429);
    expect(refused.response.setHeader).toHaveBeenCalledWith(
      'Retry-After',
      expect.any(String),
    );
    expect(() =>
      guard.canActivate(context('POST', '/api/x-card/interests').ctx),
    ).toThrow(HttpException);
    // Another address has its own bucket, and share clicks are not part of it.
    expect(
      guard.canActivate(context('POST', '/api/x-card', '198.51.100.7').ctx),
    ).toBe(true);
    expect(
      guard.canActivate(context('POST', '/api/x-card/abcdefghijkl/action').ctx),
    ).toBe(true);
  });
  it('throttles X card opt-outs per address in their own bucket', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 10; i++)
      guard.canActivate(context('POST', '/api/x-card/opt-out').ctx);
    expect(() =>
      guard.canActivate(context('POST', '/api/x-card/opt-out').ctx),
    ).toThrow(HttpException);
    // Making cards is a separate bucket.
    expect(guard.canActivate(context('POST', '/api/x-card').ctx)).toBe(true);
  });
  it('throttles the public X card wall per address, apart from card reads', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 120; i++)
      guard.canActivate(context('GET', '/api/x-card/wall').ctx);
    expect(() =>
      guard.canActivate(context('GET', '/API/X-Card/Wall/').ctx),
    ).toThrow(HttpException);
    expect(
      guard.canActivate(context('GET', '/api/x-card/abcdefghijkl').ctx),
    ).toBe(true);
  });
  it('bounds combined news feed requests per address', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 15; i++)
      guard.canActivate(context('GET', '/api/news/for-you').ctx);
    expect(() =>
      guard.canActivate(context('GET', '/api/news/trending').ctx),
    ).toThrow(HttpException);
  });
  it('limits agent messages per address and sets Retry-After', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 20; i++)
      expect(guard.canActivate(context('POST', '/api/agent/message').ctx)).toBe(
        true,
      );
    const { ctx, response } = context('POST', '/api/agent/message/stream');
    let thrown: unknown;
    try {
      guard.canActivate(ctx);
    } catch (error) {
      thrown = error;
    }
    expect(status(thrown)).toBe(429);
    expect(response.setHeader).toHaveBeenCalledWith(
      'Retry-After',
      expect.any(String),
    );
    // Another client is unaffected.
    expect(
      guard.canActivate(
        context('POST', '/api/agent/message', '198.51.100.2').ctx,
      ),
    ).toBe(true);
  });

  it('limits paid-provider routes such as quotes and stock news', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 30; i++) {
      guard.canActivate(context('POST', '/api/execution/quote').ctx);
      guard.canActivate(context('GET', '/api/stocks/nvda/news').ctx);
    }
    expect(() =>
      guard.canActivate(context('GET', '/api/signals/nvda').ctx),
    ).toThrow(HttpException);
  });

  it('never limits health checks or CORS preflights', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 1_000; i++) {
      expect(guard.canActivate(context('GET', '/api/health/ready').ctx)).toBe(
        true,
      );
      expect(
        guard.canActivate(context('OPTIONS', '/api/agent/message').ctx),
      ).toBe(true);
    }
  });

  it('ignores letter case, which Express routing also ignores', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 5; i++)
      guard.canActivate(context('POST', '/API/WaitList').ctx);
    expect(() =>
      guard.canActivate(context('POST', '/api/Waitlist/').ctx),
    ).toThrow(HttpException);
    for (let i = 0; i < 595; i++)
      guard.canActivate(context('GET', '/API/Stocks').ctx);
    expect(() => guard.canActivate(context('GET', '/Api/stocks').ctx)).toThrow(
      HttpException,
    );
  });

  it('limits pasted-address scans separately from signed-in Wrapped', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 6; i++)
      expect(
        guard.canActivate(context('POST', '/api/wrapped/address').ctx),
      ).toBe(true);
    expect(() =>
      guard.canActivate(context('POST', '/api/wrapped/address').ctx),
    ).toThrow(HttpException);
    expect(guard.canActivate(context('POST', '/api/wrapped').ctx)).toBe(true);
    expect(
      guard.canActivate(
        context('GET', '/api/wrapped/address/abcdefghijkl').ctx,
      ),
    ).toBe(true);
  });

  it('counts one IPv6 /64 as one wrapped-address bucket', () => {
    const guard = new RateLimitGuard();
    const inside = '2001:db8:1:2::1';
    for (let i = 0; i < 6; i++)
      expect(
        guard.canActivate(context('POST', '/api/wrapped/address', inside).ctx),
      ).toBe(true);
    expect(() =>
      guard.canActivate(
        context('POST', '/api/wrapped/address', '2001:db8:1:2::abcd').ctx,
      ),
    ).toThrow(HttpException);
    expect(
      guard.canActivate(
        context('POST', '/api/wrapped/address', '2001:db8:9:9::1').ctx,
      ),
    ).toBe(true);
  });

  it('applies a generous default to ordinary reads', () => {
    const guard = new RateLimitGuard();
    for (let i = 0; i < 600; i++)
      guard.canActivate(context('GET', '/api/stocks').ctx);
    expect(() => guard.canActivate(context('GET', '/api/stocks').ctx)).toThrow(
      HttpException,
    );
  });
});

describe('AgentUsageLimit', () => {
  it('caps each wallet per day without affecting other wallets', () => {
    const limit = new AgentUsageLimit();
    for (let i = 0; i < 200; i++) limit.assertAllowed('wallet-a');
    expect(() => limit.assertAllowed('wallet-a')).toThrow(HttpException);
    expect(() => limit.assertAllowed('wallet-b')).not.toThrow();
  });

  it('spends the model weight of each message and reports what is left', () => {
    const limit = new AgentUsageLimit();
    const now = Date.parse('2026-12-09T00:00:00Z');
    for (let i = 0; i < 32; i++)
      limit.assertAllowed('wallet-a', undefined, 6, now + i);
    expect(limit.status('wallet-a', now + 100)).toMatchObject({
      limit: 200,
      used: 192,
      remaining: 8,
    });
    // A heavy model no longer fits; the default still does.
    const response = { setHeader: jest.fn() };
    expect(() =>
      limit.assertAllowed('wallet-a', response, 10, now + 100),
    ).toThrow(HttpException);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', '86400');
    expect(() =>
      limit.assertAllowed('wallet-a', undefined, 1, now + 100),
    ).not.toThrow();
    // A day later the window is clear.
    expect(
      limit.status('wallet-a', now + 24 * 60 * 60_000 + 100),
    ).toMatchObject({ used: 0, remaining: 200, resetsAt: null });
  });
});

describe('clientIp', () => {
  it('prefers the Express-resolved address and falls back to the socket', () => {
    expect(clientIp({ ip: '203.0.113.1' })).toBe('203.0.113.1');
    expect(clientIp({ socket: { remoteAddress: '10.0.0.2' } })).toBe(
      '10.0.0.2',
    );
    expect(clientIp({})).toBe('unknown');
  });
});
