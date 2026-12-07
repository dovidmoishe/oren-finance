import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { parsePerformanceBatch, routeBucket, resourceBucket } from "../lib/performance-schema.ts";

const require = createRequire(import.meta.url);
function load(file, mocks = {}, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(code, { exports, AbortController, DOMException, Error, Date, setTimeout, clearTimeout,
    require: (id) => id in mocks ? mocks[id] : require(id), ...globals });
  return exports;
}

test("visibility requires non-zero intersection and a foreground document", () => {
  let callback, cleanup, value;
  const listeners = new Map();
  const document = { hidden: false, addEventListener: (event, fn) => listeners.set(event, fn), removeEventListener: (event) => listeners.delete(event) };
  const hook = load("../hooks/use-element-visible.ts", { react: {
    useState: () => [false, (next) => { value = next; }],
    useEffect: (fn) => { cleanup = fn(); },
  } }, { document, IntersectionObserver: class {
    constructor(fn) { callback = fn; } observe() {} disconnect() {}
  } }).useElementVisible;
  assert.equal(hook({ current: {} }), false);
  callback([{ isIntersecting: true, intersectionRect: { width: 0, height: 20 } }]);
  assert.equal(value, false);
  callback([{ isIntersecting: true, intersectionRect: { width: 20, height: 20 } }]);
  assert.equal(value, true);
  document.hidden = true;
  listeners.get("visibilitychange")();
  assert.equal(value, false);
  cleanup();
  assert.equal(listeners.size, 0);
});

test("telemetry rejects identifiers and non-finite data; dynamic routes contain no identifiers", () => {
  const metric = { name: "LCP", value: 1234, route: "stock", device: "phone", browser: "safari" };
  assert.deepEqual(parsePerformanceBatch([metric]), [metric]);
  for (const bad of [{ ...metric, wallet: "private" }, { ...metric, route: "/app/stocks/private" }, { ...metric, value: Infinity }, { ...metric, name: "anything" }]) {
    assert.equal(parsePerformanceBatch([bad]), undefined);
  }
  assert.equal(parsePerformanceBatch(Array(9).fill(metric)), undefined);
  assert.equal(routeBucket("/app/stocks/private-id"), "stock");
  assert.equal(resourceBucket("/api/portfolio/private-wallet/history"), "history");
  assert.equal(resourceBucket("/api/stocks/private-id/chart"), "chart");
});

test("public GETs have a read deadline and avoid JSON preflights; mutations keep their original signal", async () => {
  const calls = [], timings = [];
  const api = load("../services/api-client.ts", {
    "../lib/performance-client": { recordPerformanceMetric: (m) => timings.push(m) },
    "../lib/performance-schema": { resourceBucket },
  }, { URL, process: { env: { NEXT_PUBLIC_OREN_API_URL: "https://api.example.test/api" } },
    fetch: async (...args) => { calls.push(args); return { ok: true, json: async () => ({}) }; } });
  const signal = new AbortController().signal;
  await api.apiRequest("/stocks", { signal });
  assert.equal(calls[0][1].headers["Content-Type"], undefined);
  assert.notEqual(calls[0][1].signal, signal);
  await api.apiRequest("/execution/approvals", { method: "POST", body: { intent: "test" }, signal });
  assert.equal(calls[1][1].signal, signal);
  assert.equal(calls[1][1].headers["Content-Type"], "application/json");
  assert.equal(timings.length, 1);
});

test("performance collector enforces payload, origin and log budgets", async () => {
  const logs = [];
  const { POST } = load("../app/api/telemetry/performance/route.ts", {
    "@/lib/performance-schema": { parsePerformanceBatch },
  }, { Request, Response, URL, TextDecoder, Uint8Array, console: { info: (event) => logs.push(JSON.parse(event)) } });
  const metric = { name: "INP", value: 123, route: "markets", device: "phone", browser: "chromium" };
  const request = (body, headers = {}) => new Request("https://oren.test/api/telemetry/performance", {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers },
  });
  assert.equal((await POST(request([metric]))).status, 204);
  assert.deepEqual(logs[0], { event: "oren.performance", metrics: [metric] });
  assert.equal((await POST(request([{ ...metric, wallet: "private" }]))).status, 400);
  assert.equal((await POST(request([metric], { origin: "https://foreign.test" }))).status, 403);
  assert.equal((await POST(request([metric], { origin: "http://oren.test" }))).status, 403);
  assert.equal((await POST(request([metric], { origin: "https://public.test", host: "public.test", "x-forwarded-proto": "https" }))).status, 204);
  assert.equal((await POST(request("x".repeat(5000)))).status, 413);
  assert.equal((await POST(request([metric], { "content-type": "text/plain" }))).status, 415);
  assert.equal(logs.length, 2);
  for (let i = 0; i < 120; i++) await POST(request([metric]));
  assert.equal((await POST(request([metric]))).status, 429);
  assert(logs.length <= 120);
});

test("telemetry sampling honors privacy preferences and sends only bucketed values without cookies", async () => {
  const sent = [];
  function client(navigator) {
    const consent = { analyticsAllowed: () => true, currentConsent: () => "granted", subscribeConsent: () => () => {} };
    return load("../lib/performance-client.ts", { "./performance-schema": { routeBucket }, "./consent": consent }, {
      process: { env: { NEXT_PUBLIC_PERFORMANCE_SAMPLE_RATE: "1" } },
      window: { location: { pathname: "/app/stocks/private-asset" }, innerWidth: 390 }, navigator,
      fetch: async (...args) => { sent.push(args); }, setTimeout: () => 1, clearTimeout() {},
    });
  }
  const blocked = client({ doNotTrack: "1", userAgent: "Safari/1" });
  blocked.recordPerformanceMetric({ name: "LCP", value: 1000 });
  blocked.flushPerformanceMetrics();
  assert.equal(sent.length, 0);
  const allowed = client({ userAgent: "Safari/1" });
  allowed.recordPerformanceMetric({ name: "LCP", value: 1000.12345 });
  allowed.flushPerformanceMetrics();
  assert.equal(sent[0][0], "/api/telemetry/performance");
  assert.equal(sent[0][1].credentials, "omit");
  assert.equal(sent[0][1].body.includes("private-asset"), false);
  assert.deepEqual(JSON.parse(sent[0][1].body), [{ name: "LCP", value: 1000.123, route: "stock", device: "phone", browser: "safari" }]);
});
