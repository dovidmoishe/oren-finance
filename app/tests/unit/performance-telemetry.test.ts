// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { parsePerformanceBatch, resourceBucket, routeBucket } from "@/lib/performance-schema";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock("@/lib/performance-client");
  vi.doUnmock("@/lib/consent");
  vi.resetModules();
});

describe("telemetry schema", () => {
  it("rejects identifiers and non-finite data; dynamic routes carry no identifiers", () => {
    const metric = { name: "LCP", value: 1234, route: "stock", device: "phone", browser: "safari" };
    expect(parsePerformanceBatch([metric])).toEqual([metric]);
    for (const bad of [{ ...metric, wallet: "private" }, { ...metric, route: "/app/stocks/private" }, { ...metric, value: Infinity }, { ...metric, name: "anything" }]) {
      expect(parsePerformanceBatch([bad])).toBeUndefined();
    }
    expect(parsePerformanceBatch(Array(9).fill(metric))).toBeUndefined();
    expect(routeBucket("/app/stocks/private-id")).toBe("stock");
    expect(resourceBucket("/api/portfolio/private-wallet/history")).toBe("history");
    expect(resourceBucket("/api/stocks/private-id/chart")).toBe("chart");
  });
});

describe("API client", () => {
  it("gives public GETs a read deadline without a JSON preflight; mutations keep their own signal", async () => {
    const timings: unknown[] = [];
    vi.doMock("@/lib/performance-client", () => ({ recordPerformanceMetric: (metric: unknown) => timings.push(metric) }));
    vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "https://api.example.test/api");
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    const { apiRequest } = await import("@/services/api-client");

    const signal = new AbortController().signal;
    await apiRequest("/stocks", { signal });
    const read = fetchMock.mock.calls[0][1]!;
    expect((read.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    expect(read.signal).not.toBe(signal);

    await apiRequest("/execution/approvals", { method: "POST", body: { intent: "test" }, signal });
    const write = fetchMock.mock.calls[1][1]!;
    expect(write.signal).toBe(signal);
    expect((write.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(timings).toHaveLength(1);
  });
});

describe("performance collector route", () => {
  it("enforces payload, origin and log budgets", async () => {
    const logs: unknown[] = [];
    vi.spyOn(console, "info").mockImplementation((event: string) => { logs.push(JSON.parse(event)); });
    const { POST } = await import("@/app/api/telemetry/performance/route");
    const metric = { name: "INP", value: 123, route: "markets", device: "phone", browser: "chromium" };
    const request = (body: unknown, headers: Record<string, string> = {}) => new Request("https://oren.test/api/telemetry/performance", {
      method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers },
    });
    expect((await POST(request([metric]))).status).toBe(204);
    expect(logs[0]).toEqual({ event: "oren.performance", metrics: [metric] });
    expect((await POST(request([{ ...metric, wallet: "private" }]))).status).toBe(400);
    expect((await POST(request([metric], { origin: "https://foreign.test" }))).status).toBe(403);
    expect((await POST(request([metric], { origin: "http://oren.test" }))).status).toBe(403);
    expect((await POST(request([metric], { origin: "https://public.test", host: "public.test", "x-forwarded-proto": "https" }))).status).toBe(204);
    expect((await POST(request("x".repeat(5000)))).status).toBe(413);
    expect((await POST(request([metric], { "content-type": "text/plain" }))).status).toBe(415);
    expect(logs).toHaveLength(2);
    for (let i = 0; i < 120; i++) await POST(request([metric]));
    expect((await POST(request([metric]))).status).toBe(429);
    expect(logs.length).toBeLessThanOrEqual(120);
  });
});

describe("performance client", () => {
  async function client(navigator: Partial<Navigator>) {
    vi.resetModules();
    vi.doMock("@/lib/consent", () => ({ analyticsAllowed: () => true, currentConsent: () => "granted", subscribeConsent: () => () => {} }));
    vi.stubEnv("NEXT_PUBLIC_PERFORMANCE_SAMPLE_RATE", "1");
    vi.stubGlobal("window", { location: { pathname: "/app/stocks/private-asset" }, innerWidth: 390 });
    vi.stubGlobal("navigator", navigator);
    return import("@/lib/performance-client");
  }

  it("honours privacy preferences and sends only bucketed values without cookies", async () => {
    const sent = vi.fn<typeof fetch>(async () => new Response(null));
    vi.stubGlobal("fetch", sent);

    const blocked = await client({ doNotTrack: "1", userAgent: "Safari/1" });
    blocked.recordPerformanceMetric({ name: "LCP", value: 1000 });
    blocked.flushPerformanceMetrics();
    expect(sent).not.toHaveBeenCalled();

    const allowed = await client({ userAgent: "Safari/1" });
    allowed.recordPerformanceMetric({ name: "LCP", value: 1000.12345 });
    allowed.flushPerformanceMetrics();
    const [url, init] = sent.mock.calls[0];
    expect(url).toBe("/api/telemetry/performance");
    expect(init!.credentials).toBe("omit");
    expect(String(init!.body)).not.toContain("private-asset");
    expect(JSON.parse(String(init!.body))).toEqual([{ name: "LCP", value: 1000.123, route: "stock", device: "phone", browser: "safari" }]);
  });
});
