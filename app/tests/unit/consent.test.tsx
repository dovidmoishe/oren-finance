import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A cookie jar that records what was written, like `document.cookie`: reads
 * return `name=value` pairs, writes keep only the pair.
 */
function cookieJar(initial = "") {
  const jar = new Map(initial.split(";").map((part) => part.trim()).filter(Boolean).map((part) => part.split("=") as [string, string]));
  const written: string[] = [];
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
    set(value: string) {
      written.push(value);
      const [pair] = value.split(";");
      const [name, ...rest] = pair.split("=");
      jar.set(name.trim(), rest.join("="));
    },
  });
  return written;
}

function privacySignals(signals: { globalPrivacyControl?: boolean; doNotTrack?: string }) {
  vi.stubGlobal("navigator", { ...navigator, userAgent: "Chrome/140", ...signals });
}

/** A fresh page load: the consent module caches the choice per page. */
async function loadConsent() {
  vi.resetModules();
  return import("@/lib/consent");
}

const storage = window.localStorage;

beforeEach(() => {
  storage.clear();
  delete document.documentElement.dataset.consent;
  cookieJar();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  // Back to jsdom's own cookie accessor.
  delete (document as { cookie?: string }).cookie;
});

describe("the consent choice", () => {
  it("reads only its own versioned cookie, and privacy signals refuse without asking", async () => {
    const consent = await loadConsent();
    expect(consent.consentFromCookie("a=1; oren-consent=1.granted; b=2")).toBe("granted");
    expect(consent.consentFromCookie("oren-consent=1.denied")).toBe("denied");
    for (const cookie of ["", "oren-consent=yes", "oren-consent=0.granted", "x-oren-consent=1.granted"]) {
      expect(consent.consentFromCookie(cookie), cookie).toBeUndefined();
    }
    expect(consent.hasPrivacySignal({ globalPrivacyControl: true })).toBe(true);
    expect(consent.hasPrivacySignal({ doNotTrack: "1" })).toBe(true);
    expect(consent.hasPrivacySignal({ doNotTrack: "0" })).toBe(false);

    privacySignals({ globalPrivacyControl: true });
    expect((await loadConsent()).currentConsent()).toBe("denied");
    cookieJar("oren-consent=1.granted");
    expect((await loadConsent()).currentConsent()).toBe("granted");
  });

  it("marks the page pending before paint only when nothing is decided", async () => {
    const { consentBootScript } = await loadConsent();
    const run = (cookie: string, signals: { globalPrivacyControl?: boolean; doNotTrack?: string } = {}) => {
      delete document.documentElement.dataset.consent;
      cookieJar(cookie);
      privacySignals(signals);
      new Function(consentBootScript)();
      return document.documentElement.dataset.consent;
    };
    expect(run("")).toBe("pending");
    expect(run("oren-consent=yes")).toBe("pending");
    expect(run("oren-consent=1.granted")).toBeUndefined();
    expect(run("theme=dark; oren-consent=1.denied")).toBeUndefined();
    expect(run("", { globalPrivacyControl: true })).toBeUndefined();
    expect(run("", { doNotTrack: "1" })).toBeUndefined();
  });

  it("saves a refusal, hides the notice and deletes analytics state but nothing essential", async () => {
    vi.stubGlobal("location", { ...window.location, protocol: "https:" });
    const written = cookieJar();
    storage.setItem("oren.growth.v1", "{\"visitorId\":\"v\"}");
    storage.setItem("oren-theme", "dark");
    document.documentElement.dataset.consent = "pending";
    const consent = await loadConsent();
    const notified = vi.fn();
    consent.subscribeConsent(notified);
    expect(consent.currentConsent()).toBeUndefined();

    consent.setConsent("denied");
    expect(written[0]).toMatch(/^oren-consent=1\.denied; Path=\/; Max-Age=\d+; SameSite=Lax; Secure$/);
    expect(Number(written[0].match(/Max-Age=(\d+)/)![1])).toBeLessThanOrEqual(60 * 60 * 24 * 183);
    expect(document.documentElement.dataset.consent).toBeUndefined();
    expect(storage.getItem("oren.growth.v1")).toBeNull();
    expect(storage.getItem("oren-theme")).toBe("dark");
    expect(consent.analyticsAllowed()).toBe(false);
    expect(notified).toHaveBeenCalledTimes(1);

    consent.setConsent("granted");
    expect(consent.analyticsAllowed()).toBe(true);
    expect(notified).toHaveBeenCalledTimes(2);

    const opened = vi.fn();
    window.addEventListener(consent.CONSENT_OPEN_EVENT, opened);
    consent.openConsentSettings();
    window.removeEventListener(consent.CONSENT_OPEN_EVENT, opened);
    expect(document.documentElement.dataset.consent).toBe("pending");
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("stores the choice without Secure over http in local development", async () => {
    vi.stubGlobal("location", { ...window.location, protocol: "http:" });
    const written = cookieJar();
    (await loadConsent()).setConsent("granted");
    expect(written[0]).not.toMatch(/Secure/);
  });
});

describe("performance timings", () => {
  async function performanceClient(initial: "granted" | "denied" | undefined) {
    vi.resetModules();
    const state = { consent: initial };
    const listeners = new Set<() => void>();
    vi.doMock("@/lib/consent", () => ({
      analyticsAllowed: () => state.consent === "granted",
      currentConsent: () => state.consent,
      subscribeConsent: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    }));
    vi.stubEnv("NEXT_PUBLIC_PERFORMANCE_SAMPLE_RATE", "1");
    const sent: Array<{ name: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(...JSON.parse(String(init.body)));
      return new Response(null, { status: 204 });
    }));
    const client = await import("@/lib/performance-client");
    return {
      ...client,
      sent,
      decide(choice: "granted" | "denied") {
        state.consent = choice;
        for (const listener of listeners) listener();
      },
    };
  }

  afterEach(() => {
    vi.doUnmock("@/lib/consent");
  });

  it("wait in memory until analytics is accepted", async () => {
    const page = await performanceClient(undefined);
    page.recordPerformanceMetric({ name: "LCP", value: 1200 });
    page.recordPerformanceMetric({ name: "FCP", value: 800 });
    page.flushPerformanceMetrics();
    expect(page.sent).toHaveLength(0);
    page.decide("granted");
    expect(page.sent.map((metric) => metric.name)).toEqual(["LCP", "FCP"]);
  });

  it("are dropped by a refusal, even if analytics is accepted later", async () => {
    const page = await performanceClient(undefined);
    page.recordPerformanceMetric({ name: "LCP", value: 1200 });
    page.decide("denied");
    page.decide("granted");
    expect(page.sent).toHaveLength(0);
  });

  it("are never recorded once refused", async () => {
    const page = await performanceClient("denied");
    page.recordPerformanceMetric({ name: "LCP", value: 1200 });
    page.flushPerformanceMetrics();
    expect(page.sent).toHaveLength(0);
  });

  it("keep at most 24 while undecided", async () => {
    const page = await performanceClient(undefined);
    for (let index = 0; index < 60; index += 1) page.recordPerformanceMetric({ name: "LCP", value: index });
    page.decide("granted");
    expect(page.sent).toHaveLength(24);
  });
});

describe("visit analytics", () => {
  async function growthCollector(consent: "unknown" | "undecided" | "denied" | "granted") {
    vi.resetModules();
    storage.setItem("oren.growth.v1", JSON.stringify({ visitorId: "v1", sessionId: "s1", sessionSeenAt: Date.now(), first: { source: "x" } }));
    const posts: Array<{ event: string }> = [];
    vi.doMock("next/navigation", () => ({ usePathname: () => "/" }));
    vi.doMock("@/services/growth-service", () => ({ sendGrowthEvent: async (body: { event: string }) => { posts.push(body); } }));
    vi.doMock("@/lib/consent", () => ({ analyticsAllowed: () => consent === "granted" }));
    vi.doMock("@/lib/use-consent", () => ({ useConsent: () => consent }));
    const collector = await import("@/components/growth/growth-collector");
    return { ...collector, posts };
  }

  afterEach(() => {
    for (const id of ["next/navigation", "@/services/growth-service", "@/lib/consent", "@/lib/use-consent"]) vi.doUnmock(id);
  });

  it.each(["unknown", "undecided", "denied"] as const)("send nothing while consent is %s", async (consent) => {
    const growth = await growthCollector(consent);
    render(<growth.GrowthCollector />);
    growth.trackSetup("copy_instructions", "setup");
    await Promise.resolve();
    expect(growth.posts).toHaveLength(0);
    expect(growth.consentAttributionHeader()).toEqual({});
  });

  it("count the page once the visitor accepts", async () => {
    const growth = await growthCollector("granted");
    render(<growth.GrowthCollector />);
    await Promise.resolve();
    expect(growth.posts).toHaveLength(1);
    expect(growth.posts[0].event).toBe("pageview");
    expect(growth.consentAttributionHeader()).toHaveProperty("X-Oren-Attribution");
  });
});

describe("the Privy session hint", () => {
  function keyed(entries: Record<string, string>) {
    const keys = Object.keys(entries);
    return { length: keys.length, key: (index: number) => keys[index] ?? null };
  }

  it("detects a session from Privy's tokens or cookies, and only Privy's", async () => {
    const { hasPrivySession, isPrivyTokenKey } = await import("@/components/auth/privy-session-hint");
    expect(hasPrivySession({ cookie: "", local: keyed({ "privy:caid": "x", "oren-theme": "dark", "privy:connections": "[]" }) })).toBe(false);
    expect(hasPrivySession({ cookie: "", local: keyed({ "privy:refresh_token": "\"r\"" }) })).toBe(true);
    expect(hasPrivySession({ cookie: "", local: keyed({ "privy:token": "\"t\"" }) })).toBe(true);
    expect(hasPrivySession({ cookie: "", local: keyed({ "privy:app-1:token": "\"t\"" }) })).toBe(true);
    expect(hasPrivySession({ cookie: "", local: keyed({}), session: keyed({ "privy:refresh_token": "\"r\"" }) })).toBe(true);
    expect(hasPrivySession({ cookie: "NEXT_LOCALE=en; privy-session=t", local: keyed({}) })).toBe(true);
    expect(hasPrivySession({ cookie: "NEXT_LOCALE=en; xprivy-session=t", local: keyed({}) })).toBe(false);
    expect(isPrivyTokenKey("privy:refresh_token")).toBe(true);
    // A cleared storage area (key null) may have removed the tokens.
    expect(isPrivyTokenKey(null)).toBe(true);
    expect(isPrivyTokenKey("privy:caid")).toBe(false);
  });

  it("loads Privy for a return from signing in with X, before any token is stored", async () => {
    const { isOAuthReturn } = await import("@/components/auth/privy-session-hint");
    expect(isOAuthReturn("?privy_oauth_code=c&privy_oauth_state=s&privy_oauth_provider=twitter")).toBe(true);
    expect(isOAuthReturn("?privy_oauth_state=s")).toBe(false);
    expect(isOAuthReturn("?ref=abcdefghijkl")).toBe(false);
  });

  it("loads Privy for an X return without reading it as signed in", async () => {
    const { browserHasPrivySession, privyNeededOnLoad } = await import("@/components/auth/privy-session-hint");
    window.history.replaceState(null, "", "/card?privy_oauth_code=c&privy_oauth_state=s");
    try {
      expect(privyNeededOnLoad()).toBe(true);
      // A cancelled X login must not flip the nav to Dashboard.
      expect(browserHasPrivySession()).toBe(false);
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("counts blocked storage as a possible session", async () => {
    const { browserHasPrivySession } = await import("@/components/auth/privy-session-hint");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() { throw new DOMException("The operation is insecure.", "SecurityError"); },
    });
    expect(browserHasPrivySession()).toBe(true);
  });
});
