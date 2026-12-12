import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { looksLikeOldStockPath, oldStockRedirectPath } from "@/lib/stock-redirect";

const catalog = [
  { id: "stock-bbmtgf7a", ticker: "BE", name: "Bloom Energy", liquidityUsd: 90_000 },
  { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies", liquidityUsd: 53_000 },
  { id: "pre-prestj4y", ticker: "ANDURIL", name: "Anduril", liquidityUsd: 40_000 },
  { id: "solana-NETqruv6", ticker: "SOLANA-NETQRUV6", name: "solana-NETqruv6", liquidityUsd: 199_000 },
  { id: "stock-zzzzzzzz", ticker: "NONAME", name: "stock-zzzzzzzz" },
  { id: "tesla", ticker: "TSLA", name: "Tesla", liquidityUsd: 6_000_000 },
  { id: "cheescake-factory", ticker: "CAKE", name: "Cheesecake Factory", liquidityUsd: 54_000 },
];

it("sends an old catalog id to the company slug and keeps subpaths", () => {
  expect(oldStockRedirectPath("/app/stocks/stock-bbmtgf7a", catalog)).toBe("/app/stocks/bloom-energy");
  expect(oldStockRedirectPath("/app/stocks/stock-cfdp5ssu", catalog)).toBe("/app/stocks/dell-technologies");
  expect(oldStockRedirectPath("/app/stocks/pre-prestj4y", catalog)).toBe("/app/stocks/anduril");
  expect(oldStockRedirectPath("/app/stocks/stock-bbmtgf7a/opengraph-image", catalog)).toBe("/app/stocks/bloom-energy/opengraph-image");
});

it("leaves readable slugs, tickers, unknown ids, nameless codes and mints alone", () => {
  expect(oldStockRedirectPath("/app/stocks/tesla", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/TSLA", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/bloom-energy", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/stock-unknown1", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/stock-zzzzzzzz", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/solana-NETqruv6", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/stock-bbmtgf7a", [])).toBeUndefined();
  expect(oldStockRedirectPath("/app/markets", catalog)).toBeUndefined();
  expect(oldStockRedirectPath("/app/stocks/%E0%A4%A", catalog)).toBeUndefined();
});

it("only looks at raw codes under /app/stocks, so readable slugs never wait on the catalog", () => {
  expect(looksLikeOldStockPath("/app/stocks/stock-bbmtgf7a")).toBe(true);
  expect(looksLikeOldStockPath("/app/stocks/pre-prestj4y/opengraph-image")).toBe(true);
  expect(looksLikeOldStockPath("/app/stocks/tesla")).toBe(false);
  expect(looksLikeOldStockPath("/app/stocks")).toBe(false);
  expect(looksLikeOldStockPath("/stock-bbmtgf7a")).toBe(false);
});

const apiCatalog = {
  items: catalog.map(({ liquidityUsd, ...stock }) => ({ ...stock, liquidity: liquidityUsd })),
  pagination: { totalPages: 1 },
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "https://api.test/api");
  fetchMock = vi.fn(async () => Response.json(apiCatalog));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function run(path: string) {
  const { proxy } = await import("@/proxy");
  return proxy(new NextRequest(`https://oren.finance${path}`));
}

it("proxy answers an old id with a 308 to the readable slug and keeps the query string", async () => {
  const response = await run("/app/stocks/stock-bbmtgf7a?utm_source=x&ref=1");
  expect(response.status).toBe(308);
  expect(response.headers.get("location")).toBe("https://oren.finance/app/stocks/bloom-energy?utm_source=x&ref=1");
  const image = await run("/app/stocks/pre-prestj4y/opengraph-image?abc");
  expect(image.status).toBe(308);
  expect(image.headers.get("location")).toBe("https://oren.finance/app/stocks/anduril/opengraph-image?abc");
});

it("proxy passes readable slugs and unknown ids through without reading the catalog", async () => {
  for (const path of ["/app/stocks/tesla", "/app/stocks/TSLA?x=1", "/app/stocks/cheescake-factory"]) {
    const response = await run(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  }
  expect(fetchMock).not.toHaveBeenCalled();
  const unknown = await run("/app/stocks/stock-unknown1");
  expect(unknown.headers.get("location")).toBeNull();
  const mint = await run("/app/stocks/solana-NETqruv6");
  expect(mint.headers.get("location")).toBeNull();
});

it("proxy reads the catalog once for several requests and passes through when the API is down", async () => {
  await run("/app/stocks/stock-bbmtgf7a");
  await run("/app/stocks/stock-cfdp5ssu");
  expect(fetchMock).toHaveBeenCalledTimes(1);

  vi.resetModules();
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error("down"));
  const response = await run("/app/stocks/stock-bbmtgf7a");
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
});

it("overrides client nonces and grants inline script permission only for this response", async () => {
  const { proxy } = await import("@/proxy");
  const request = new NextRequest("https://oren.finance/app", { headers: { "x-nonce": "forged" } });
  const { headers } = await proxy(request);
  const nonce = headers.get("x-middleware-request-x-nonce");
  expect(nonce).toBeTruthy();
  expect(nonce).not.toBe("forged");
  const policy = headers.get("content-security-policy");
  expect(policy).toBe(headers.get("x-middleware-request-content-security-policy"));
  expect(policy).toContain(`'nonce-${nonce}'`);
  expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect((await proxy(request)).headers.get("content-security-policy")).not.toBe(policy);
});
