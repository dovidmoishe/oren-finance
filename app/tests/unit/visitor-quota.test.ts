import { describe, expect, it } from "vitest";
import { isLinkPreviewBot, visitorQuota } from "@/lib/visitor-quota";

const WINDOW = 10 * 60_000;

describe("the visitor quota", () => {
  it("admits up to the limit per visitor in the window, then says how long to wait", () => {
    const admit = visitorQuota({ limit: 2, windowMs: WINDOW });
    expect(admit("a", 0).ok).toBe(true);
    expect(admit("a", 1_000).ok).toBe(true);
    expect(admit("a", 2_000)).toEqual({ ok: false, retryAfter: 598 });
    // Other visitors have their own allowance.
    expect(admit("b", 2_000).ok).toBe(true);
  });

  it("frees a start once it leaves the window", () => {
    const admit = visitorQuota({ limit: 1, windowMs: WINDOW });
    expect(admit("a", 0).ok).toBe(true);
    expect(admit("a", WINDOW - 1).ok).toBe(false);
    expect(admit("a", WINDOW).ok).toBe(true);
  });

  it("waits at least a second", () => {
    const admit = visitorQuota({ limit: 1, windowMs: WINDOW });
    admit("a", 0);
    expect(admit("a", WINDOW - 10)).toEqual({ ok: false, retryAfter: 1 });
  });

  it("hands a refunded start back, once", () => {
    const admit = visitorQuota({ limit: 1, windowMs: WINDOW });
    const first = admit("a", 0);
    if (!first.ok) throw new Error("expected admission");
    first.refund();
    first.refund();
    const second = admit("a", 1);
    expect(second.ok).toBe(true);
    expect(admit("a", 2).ok).toBe(false);
  });

  it("forgets quiet visitors once it tracks too many, without forgetting active ones", () => {
    const admit = visitorQuota({ limit: 1, windowMs: WINDOW, maxVisitors: 2 });
    admit("old", 0);
    admit("active", WINDOW);
    admit("new", WINDOW + 1);
    // "old" left the window and was dropped; "active" is still limited.
    expect(admit("old", WINDOW + 2).ok).toBe(true);
    expect(admit("active", WINDOW + 2).ok).toBe(false);
  });
});

describe("link-preview bots", () => {
  const from = (userAgent: string | undefined) => new Request("https://oren.finance/card/abcdefghijkl/image", userAgent ? { headers: { "user-agent": userAgent } } : {});

  it("recognises the crawlers that unfurl shared links", () => {
    for (const agent of ["Twitterbot/1.0", "facebookexternalhit/1.1", "Slackbot-LinkExpanding 1.0", "Mozilla/5.0 (compatible; Discordbot/2.0)", "WhatsApp/2.23", "TelegramBot (like TwitterBot)"]) {
      expect(isLinkPreviewBot(from(agent))).toBe(true);
    }
  });

  it("treats browsers and a missing user agent as visitors", () => {
    expect(isLinkPreviewBot(from("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1"))).toBe(false);
    expect(isLinkPreviewBot(from(undefined))).toBe(false);
  });
});
