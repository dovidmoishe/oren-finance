import "server-only";

/** A visitor's turn was refused: they may start fresh work again after `retryAfter` seconds. */
export class VisitorLimitError extends Error {
  constructor(readonly retryAfter: number) {
    super("Visitor limit reached");
  }
}

export type Admission = { ok: true; refund: () => void } | { ok: false; retryAfter: number };

/**
 * Fresh, costly work (an encode, a cold render) each visitor may start per window. In memory
 * per replica: a brake on abuse, not an accounting. Work already cached or under way should
 * not ask; work the busy queue refuses is handed back with `refund`.
 */
export function visitorQuota({ limit, windowMs, maxVisitors = 5_000 }: { limit: number; windowMs: number; maxVisitors?: number }) {
  const starts = new Map<string, number[]>();
  return function admit(visitor: string, now = Date.now()): Admission {
    const recent = (starts.get(visitor) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= limit) {
      starts.set(visitor, recent);
      return { ok: false, retryAfter: Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000)) };
    }
    recent.push(now);
    starts.set(visitor, recent);
    // Keep the map small: forget visitors who have gone quiet.
    if (starts.size > maxVisitors) for (const [key, times] of starts) if (times.every((at) => now - at >= windowMs)) starts.delete(key);
    return {
      ok: true,
      refund: () => {
        const times = starts.get(visitor);
        const index = times?.lastIndexOf(now) ?? -1;
        if (times && index >= 0) times.splice(index, 1);
      },
    };
  };
}

/**
 * Link-preview crawlers (X, Slack, Discord and the like) fetch many different cards from a few
 * addresses, so they share one larger bucket instead of a per-address one. The user agent can be
 * faked, but a faker only competes with the crawlers for that one bucket.
 */
const PREVIEW_BOTS = /twitterbot|facebookexternalhit|slackbot|discordbot|telegrambot|linkedinbot|whatsapp|applebot|googlebot|bingbot|embedly|iframely|redditbot|mastodon|bluesky/i;

export function isLinkPreviewBot(request: Request) {
  return PREVIEW_BOTS.test(request.headers.get("user-agent") ?? "");
}
