// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FingerprintSignals } from "@/lib/client-identity";

type Identity = typeof import("@/lib/client-identity");
let identity: Identity;

const signals: FingerprintSignals = {
  userAgent: "Mozilla/5.0 (Macintosh)",
  languages: ["en-GB", "en"],
  timeZone: "Europe/London",
  screenWidth: 1512,
  screenHeight: 982,
  colorDepth: 30,
  devicePixelRatio: 2,
  platform: "MacIntel",
  hardwareConcurrency: 10,
  deviceMemory: 8,
  maxTouchPoints: 0,
};

function blockStorage() {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  Object.defineProperty(globalThis, "localStorage", { value: blocked, configurable: true, writable: true });
}

describe("the device id", () => {
  beforeEach(async () => {
    // Fresh module state per test: the id and the fingerprint are memoised per page.
    vi.resetModules();
    identity = await import("@/lib/client-identity");
  });

  it("is made once, kept in local storage and reused by the next page", async () => {
    const id = identity.deviceId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(identity.deviceId()).toBe(id);
    expect(window.localStorage.getItem("oren.device")).toBe(id);

    vi.resetModules();
    const nextPage: Identity = await import("@/lib/client-identity");
    expect(nextPage.deviceId()).toBe(id);
  });

  it("replaces a stored value the API would refuse", () => {
    window.localStorage.setItem("oren.device", "bad id!");
    const id = identity.deviceId();
    expect(id).not.toBe("bad id!");
    expect(window.localStorage.getItem("oren.device")).toBe(id);
  });

  it("stays stable for the page when storage throws", () => {
    blockStorage();
    const id = identity.deviceId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(identity.deviceId()).toBe(id);
  });
});

describe("the fingerprint", () => {
  beforeEach(async () => {
    vi.resetModules();
    identity = await import("@/lib/client-identity");
  });

  it("hashes the same browser settings to the same 64-character hex", async () => {
    const first = await identity.sha256Hex(identity.canonicalSignals(signals));
    const again = await identity.sha256Hex(identity.canonicalSignals({ ...signals, languages: [...signals.languages] }));
    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(again).toBe(first);
    expect(await identity.sha256Hex(identity.canonicalSignals({ ...signals, timeZone: "America/New_York" }))).not.toBe(first);
    expect(await identity.sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("is worked out once per page", async () => {
    const hash = await identity.fingerprint();
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(identity.fingerprint()).toBe(identity.fingerprint());
  });

  it("goes without the fingerprint when hashing isn't available", async () => {
    vi.spyOn(crypto.subtle, "digest").mockRejectedValue(new Error("insecure context"));
    expect(await identity.fingerprint()).toBeUndefined();
    expect(await identity.clientIdentityHeaders()).toEqual({ "x-oren-device": identity.deviceId() });
  });
});

describe("the API client's identity headers", () => {
  const apiResponse = () => vi.fn(async () => new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } }));
  const headersOf = (fetch: ReturnType<typeof apiResponse>) => new Headers((fetch.mock.calls[0] as unknown as [URL, RequestInit])[1].headers);

  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllGlobals());

  it("sends the device id and fingerprint on writes and authenticated reads", async () => {
    const { apiRequest } = await import("@/services/api-client");
    const { deviceId, fingerprint } = await import("@/lib/client-identity");
    const fetch = apiResponse();
    vi.stubGlobal("fetch", fetch);
    await apiRequest("x-card", { method: "POST", body: { username: "dave" } });
    const sent = headersOf(fetch);
    expect(sent.get("x-oren-device")).toBe(deviceId());
    expect(sent.get("x-oren-fp")).toBe(await fingerprint());
    expect(sent.get("content-type")).toBe("application/json");

    fetch.mockClear();
    await apiRequest("portfolio", { headers: { Authorization: "Bearer token" } });
    expect(headersOf(fetch).get("x-oren-device")).toBe(deviceId());
    expect(headersOf(fetch).get("authorization")).toBe("Bearer token");
  });

  it("keeps plain public reads free of them, so they need no CORS preflight", async () => {
    const { apiRequest } = await import("@/services/api-client");
    const fetch = apiResponse();
    vi.stubGlobal("fetch", fetch);
    await apiRequest("market/assets");
    expect(headersOf(fetch).has("x-oren-device")).toBe(false);
    expect(headersOf(fetch).has("x-oren-fp")).toBe(false);
  });

  it("doesn't hold a request up for a slow fingerprint", async () => {
    vi.spyOn(crypto.subtle, "digest").mockReturnValue(new Promise(() => {}));
    const { apiRequest } = await import("@/services/api-client");
    const fetch = apiResponse();
    vi.stubGlobal("fetch", fetch);
    const started = performance.now();
    await apiRequest("x-card", { method: "POST", body: { username: "dave" } });
    expect(performance.now() - started).toBeLessThan(500);
    expect(headersOf(fetch).has("x-oren-device")).toBe(true);
    expect(headersOf(fetch).has("x-oren-fp")).toBe(false);
  });
});
