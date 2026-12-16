import { afterEach, expect, it, vi } from "vitest";
import { STOCK_FALLBACK_DESCRIPTION } from "@/lib/seo-stock";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const catalog = {
  items: [
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", category: "equity", liquidity: 6_000_000 },
    { id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf", liquidity: 240_000 },
    { id: "solana-NETqruv6", ticker: "SOLANA-NETQRUV6", name: "solana-NETqruv6", category: "equity", liquidity: 199_000 },
    { id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", category: "equity", liquidity: 800_000 },
    { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies", category: "equity", liquidity: 53_000 },
    { id: "toyota", ticker: "TM", name: "Toyota", category: "equity", liquidity: 93, price: 211.45 },
    { id: "booking", ticker: "BKNG", name: "Booking", category: "equity" },
  ],
  pagination: { totalPages: 1 },
};

const details: Record<string, unknown> = {
  nvidia: { id: "nvidia", ticker: "NVDA", name: "NVIDIA", category: "equity", liquidity: 6_000_000, variants: [], marketData: { source: "Tokens.xyz", retrievedAt: "2026-12-08T00:00:00.000Z" } },
  "roundhill-memory-etf": { id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf", liquidity: 240_000, variants: [] },
  "solana-NETqruv6": { id: "cloudflare", ticker: "NETON", name: "Cloudflare (Ondo Tokenized)", category: "equity", liquidity: 199_000, variants: [], marketData: { source: "Tokens.xyz", retrievedAt: "2026-12-08T00:00:00.000Z" } },
  cloudflare: { id: "cloudflare", ticker: "NETON", name: "Cloudflare (Ondo Tokenized)", category: "equity", liquidity: 199_000, variants: [] },
  "pre-prelwgkk": { id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", category: "equity", liquidity: 800_000, variants: [] },
  "stock-cfdp5ssu": { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies (Backpack Securities)", category: "equity", liquidity: 53_000, variants: [] },
  toyota: { id: "toyota", ticker: "TM", name: "Toyota", category: "equity", liquidity: 93, price: 211.45, variants: [] },
  booking: { id: "booking", ticker: "BKNG", name: "Booking", category: "equity", variants: [] },
};

function installApi() {
  vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "https://api.test/api");
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo) => {
    const url = String(input);
    if (url.includes("/stocks?")) return Response.json(catalog);
    const id = decodeURIComponent(url.split("/stocks/")[1] ?? "");
    const detail = details[id];
    if (!detail) return new Response("missing", { status: 404 });
    return Response.json(detail);
  }));
}

it("stock metadata drops live wording and the provider, and canonicalizes the mint to its slug", async () => {
  installApi();
  vi.resetModules();
  const { generateMetadata } = await import("@/app/app/stocks/[assetId]/page");
  const { getSeoStockIds } = await import("@/lib/seo-data");
  const meta = (assetId: string) => generateMetadata({ params: Promise.resolve({ assetId }), searchParams: Promise.resolve({}) });

  const nvidia = await meta("nvidia");
  expect(nvidia.title).toBe("NVIDIA tokenized stock (NVDA) on Solana: AI research");
  expect(nvidia.description).toBe("NVIDIA tokenized stock (NVDA) on Solana: see the price chart and read AI research on Oren. Connect an agent that trades it within limits you set.");
  expect(nvidia.alternates?.canonical).toBe("/app/stocks/nvidia");
  expect(nvidia.openGraph).not.toHaveProperty("images");
  expect(nvidia.twitter).toMatchObject({ card: "summary_large_image" });
  expect(JSON.stringify(nvidia)).not.toMatch(/live|Tokens/i);

  const etf = await meta("roundhill-memory-etf");
  expect(etf.title).toBe("Tokenized Roundhill Memory ETF (DRAM) on Solana");

  const dell = await meta("stock-cfdp5ssu");
  expect(dell.title).toBe("Dell Technologies tokenized stock (DELL) on Solana");
  expect(String(dell.title)).not.toMatch(/Backpack/);

  const mint = await meta("solana-NETqruv6");
  expect(mint.alternates?.canonical).toBe("/app/stocks/cloudflare");
  expect(mint.title).toBe("Cloudflare tokenized stock (NETON) on Solana: AI research");
  expect(String(mint.title)).not.toMatch(/\([^)]+\)\s+\(/);

  const pre = await meta("pre-prelwgkk");
  expect(pre.title).toBe("Kalshi on Solana: chart and AI research");
  expect(pre.description).not.toMatch(/tokenized stock/);
  expect(pre.robots).toMatchObject({ index: false });

  const toyota = await meta("toyota");
  expect(toyota.title).toBe("Toyota tokenized stock (TM) on Solana: AI research");
  expect(toyota.alternates?.canonical).toBe("/app/stocks/toyota");
  expect(toyota.robots).toMatchObject({ index: true });

  const booking = await meta("booking");
  expect(booking.robots).toMatchObject({ index: false });
  expect(booking.alternates?.canonical).toBe("/app/stocks/booking");

  expect(dell.alternates?.canonical).toBe("/app/stocks/dell-technologies");
  expect(dell.robots).toMatchObject({ index: false });
  const dellPage = await meta("dell-technologies");
  expect(dellPage.alternates?.canonical).toBe("/app/stocks/dell-technologies");
  expect(dellPage.robots).toMatchObject({ index: true });

  expect(await getSeoStockIds()).toEqual(["nvidia", "roundhill-memory-etf", "cloudflare", "dell-technologies", "toyota"]);
  expect(await getSeoStockIds()).not.toContain("solana-NETqruv6");
  expect(await getSeoStockIds()).not.toContain("pre-prelwgkk");
});

it("a public slug loads quotes, the card and portfolio matching from the catalog id", async () => {
  installApi();
  vi.resetModules();
  const { default: StockPage } = await import("@/app/app/stocks/[assetId]/page");
  const page = await StockPage({ params: Promise.resolve({ assetId: "dell-technologies" }), searchParams: Promise.resolve({}) });
  const props = (page as { props: { assetId: string; viewId: string } }).props;
  expect(props.assetId).toBe("stock-cfdp5ssu");
  expect(props.viewId).toBe("dell-technologies");

  const nvidia = await StockPage({ params: Promise.resolve({ assetId: "nvidia" }), searchParams: Promise.resolve({}) });
  expect((nvidia as { props: { assetId: string; viewId: string } }).props).toMatchObject({ assetId: "nvidia", viewId: "nvidia" });

  const { generateImageMetadata } = await import("@/app/app/stocks/[assetId]/opengraph-image");
  const images = await generateImageMetadata({ params: Promise.resolve({ assetId: "dell-technologies" }) });
  expect(images[0]?.alt).toBe("Dell Technologies (DELL). Research on Oren");
});

it("uses a generic description with no live wording when the stock cannot be read", async () => {
  vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_OREN_API_URL", "/api");
  vi.resetModules();
  const { generateMetadata } = await import("@/app/app/stocks/[assetId]/page");
  const metadata = await generateMetadata({ params: Promise.resolve({ assetId: "nvidia" }), searchParams: Promise.resolve({}) });
  expect(metadata.description).toBe(STOCK_FALLBACK_DESCRIPTION);
  expect(metadata.description).not.toMatch(/live/i);
  expect(metadata.openGraph).not.toHaveProperty("images");
});
