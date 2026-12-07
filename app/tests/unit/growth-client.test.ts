import { describe, expect, it } from "vitest";
import { attributionHeader, nextAttribution, nextSession, readUtms, referrerOrigin } from "@/lib/growth-client.mjs";

describe("growth client", () => {
  it("keeps the first touch through a later visit and the consent header", () => {
    const params = new URLSearchParams("utm_source=x&utm_campaign=launch&utm_content=a");
    const first = nextAttribution({ visitorId: "11111111-1111-4111-8111-111111111111" }, readUtms(params), "2026-11-01T00:00:00.000Z", "/agents");
    const later = nextAttribution(first, { source: "x", campaign: "launch", content: "b" }, "2026-11-02T00:00:00.000Z", "/agents");
    expect(later).toMatchObject({ first: { content: "a" }, last: { content: "b" } });
    const header = attributionHeader(later);
    expect(header).not.toBeNull();
    const decoded = JSON.parse(Buffer.from(header ?? "", "base64url").toString("utf8"));
    expect(decoded.first.content).toBe("a");
    expect(decoded.visitorId).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("rotates a session after 30 idle minutes and keeps it before that", () => {
    const first = nextSession(undefined, 0);
    const same = nextSession({ sessionId: first.sessionId, sessionSeenAt: 0 }, 10 * 60 * 1000);
    const rotated = nextSession({ sessionId: first.sessionId, sessionSeenAt: 0 }, 31 * 60 * 1000);
    expect(same.sessionId).toBe(first.sessionId);
    expect(same.fresh).toBe(false);
    expect(rotated.sessionId).not.toBe(first.sessionId);
    expect(rotated.fresh).toBe(true);
  });

  it("keeps only a referrer's origin, including Android apps, and never throws", () => {
    expect(referrerOrigin("https://t.co/AbC123?x=1")).toBe("https://t.co");
    expect(referrerOrigin("https://www.google.com/search?q=oren")).toBe("https://www.google.com");
    expect(referrerOrigin("android-app://com.google.android.gm/")).toBe("android-app://com.google.android.gm");
    expect(referrerOrigin("android-app://")).toBeUndefined();
    expect(referrerOrigin("chrome-extension://abc/page.html")).toBeUndefined();
    expect(referrerOrigin("not a url")).toBeUndefined();
    expect(referrerOrigin("")).toBeUndefined();
  });
});
