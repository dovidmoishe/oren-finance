import "server-only";

/**
 * Per-visitor limits for the Wrapped routes that do real work on each request (logo
 * proxying, image rendering). In memory per replica: a brake on abuse, not an accounting.
 */

/** The client address the proxy saw: the first hop of x-forwarded-for, or x-real-ip. */
export function visitorOf(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

function limiter(perMinute: number) {
  const seen = new Map<string, { at: number; count: number }>();
  return (visitor: string, now = Date.now()) => {
    const entry = seen.get(visitor);
    if (!entry || now - entry.at > 60_000) {
      seen.set(visitor, { at: now, count: 1 });
      if (seen.size > 10_000) for (const [key, value] of seen) if (now - value.at > 60_000) seen.delete(key);
      return true;
    }
    entry.count += 1;
    return entry.count <= perMinute;
  };
}

/** Logos: a story shows a handful per scene, so this is generous. */
export const allowLogo = limiter(120);
/** Story scene images: a full story prefetches about 14, plus saves. */
export const allowRender = limiter(60);
/** Link previews: crawlers fetch these from a few addresses, and the CDN serves most. */
export const allowPreview = limiter(240);
