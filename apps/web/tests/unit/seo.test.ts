import { readFileSync } from "node:fs";
import sharp from "sharp";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as seo from "@/lib/seo";
import { descriptionSentence, listedTokenSymbols, tokenSymbolLine } from "@/lib/seo-stock-facts";
import { directoryLinks, popularStocks, MARKETS_FAQ, MARKETS_INTRO, marketsJsonLd } from "@/lib/seo-directory";
import { isRawCode, publicStockSlug, redirectStockSlug } from "@/lib/seo-slug";
import { inDeployment, preview } from "./support/seo-deployment";

/** Production unless a check says otherwise. */
beforeEach(() => vi.stubEnv("NEXT_PUBLIC_DEPLOYMENT_ENV", "production"));
afterEach(() => vi.unstubAllEnvs());

/** Compares as JSON data: drops undefined fields the way the old harness did. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

it("production and local builds are indexable; preview builds are hidden from crawlers", () => {
  expect(inDeployment(undefined, () => seo.isIndexable())).toBe(true);
  expect(seo.isIndexable()).toBe(true);
  expect(preview(() => seo.isIndexable())).toBe(false);

  expect(seo.siteRobots()).toBe(undefined);
  expect(preview(() => seo.siteRobots())).toEqual({ index: false, follow: false });

  expect(plain(seo.robotsRules())).toEqual({
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: "https://oren.finance/sitemap.xml",
  });
  expect(preview(() => seo.robotsRules())).toEqual({ rules: { userAgent: "*", disallow: "/" } });

  const page = { title: "Roadmap", description: "What comes next.", path: "/roadmap" };
  expect(plain(seo.pageMetadata(page).robots)).toEqual({ index: true, follow: true });
  expect(preview(() => seo.pageMetadata(page).robots)).toEqual({ index: false, follow: false });
});

it("pages that set social metadata keep the site image, canonical url and large card", () => {
  const metadata = seo.pageMetadata({ title: "Roadmap", description: "What comes next.", path: "/roadmap" });
  expect(metadata.title).toBe("Roadmap");
  expect(metadata).toHaveProperty("alternates.canonical", "/roadmap");
  expect(plain(metadata.openGraph)).toMatchObject({ url: "/roadmap", siteName: "Oren", type: "website", images: [plain(seo.DEFAULT_OG_IMAGE)] });
  // Next fills og:title and the Twitter card from the page title and the og image.
  expect(metadata.openGraph).not.toHaveProperty("title");
  expect(metadata.twitter).not.toHaveProperty("images");
  expect(plain(metadata.twitter)).toEqual({ card: "summary_large_image", site: "@orenfinance_" });

  const segment = seo.pageMetadata({ title: "Agents", description: "d", path: "/agents", image: "segment" });
  expect(segment.openGraph).not.toHaveProperty("images");

  const article = seo.pageMetadata({ title: "Release", description: "d", path: "/changelog/release", socialTitle: "Release", article: { publishedTime: "2026-11-20T12:00:00Z" } });
  expect(article.openGraph).toMatchObject({ type: "article", publishedTime: "2026-11-20T12:00:00Z", title: "Release" });
  expect(plain(article.twitter)).toMatchObject({ card: "summary_large_image", site: "@orenfinance_", title: "Release" });
  expect(article.twitter).not.toHaveProperty("description");

  const unknownUrl = seo.pageMetadata({ title: "Tokenized stock", description: "d" });
  expect(unknownUrl).not.toHaveProperty("alternates");
  expect(unknownUrl.openGraph).not.toHaveProperty("url");
});

it("the default social image constants match the committed image", async () => {
  const image = seo.DEFAULT_OG_IMAGE;
  const meta = await sharp(readFileSync(new URL("../../app/opengraph-image.png", import.meta.url))).metadata();
  expect(meta.width).toBe(image.width);
  expect(meta.height).toBe(image.height);
  expect(readFileSync(new URL("../../app/opengraph-image.alt.txt", import.meta.url), "utf8")).toBe(image.alt);

  for (const [file, size] of [["../../app/apple-icon.png", 180], ["../../public/icon-192.png", 192], ["../../public/icon-512.png", 512], ["../../public/icon-maskable-192.png", 192], ["../../public/icon-maskable-512.png", 512]] as const) {
    const icon = await sharp(readFileSync(new URL(file, import.meta.url))).metadata();
    expect(icon.width, file).toBe(size);
    expect(icon.height, file).toBe(size);
    expect(icon.hasAlpha, `${file} must be opaque; iOS fills transparency with black`).toBe(false);
  }
});

it("stock pages name the company and ticker without a provider, a live claim, or a stacked parenthesis", () => {
  const rendered = (title: string) => `${title} | Oren`;
  const agent = "Connect an agent that trades it within limits you set.";
  const tesla = seo.stockSeo({ id: "tesla", ticker: "TSLA", name: "Tesla", category: "equity" });
  expect(plain(tesla)).toEqual({
    title: "Tesla tokenized stock (TSLA) on Solana: AI research",
    description: `Tesla tokenized stock (TSLA) on Solana: see the price chart and read AI research on Oren. ${agent}`,
    path: "/app/stocks/tesla",
  });

  // A short name has room for the full title.
  expect(seo.stockSeo({ id: "amd", ticker: "AMD", name: "AMD", category: "equity" }).title).toBe("AMD tokenized stock on Solana: chart and AI research");
  expect(seo.stockSeo({ id: "sp500", ticker: "SPYX", name: "SP500", category: "etf" }).title).toBe("SP500 tokenized ETF (SPYX) on Solana: AI research");
  // A fund whose name already says ETF is not called "ETF tokenized ETF".
  const dram = seo.stockSeo({ id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf" });
  expect(dram.title).toBe("Tokenized Roundhill Memory ETF (DRAM) on Solana");
  expect(dram.description).toMatch(/^Tokenized Roundhill Memory ETF \(DRAM\) on Solana: /);
  expect(seo.stockSeo({ id: "x", ticker: "SPX", name: "S&P 500", category: "index" }).title).toBe("S&P 500 tokenized index (SPX) on Solana: AI research");

  const dell = seo.stockSeo({ id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies (Backpack Securities)", category: "equity" });
  expect(dell.title).toBe("Dell Technologies tokenized stock (DELL) on Solana");

  const cloudflare = seo.stockSeo({ id: "cloudflare", ticker: "NETON", name: "Cloudflare (Ondo Tokenized)", category: "equity" });
  expect(cloudflare.title).toBe("Cloudflare tokenized stock (NETON) on Solana: AI research");
  expect(cloudflare.title).not.toMatch(/\([^)]+\)\s+\(/);

  const vaneck = seo.stockSeo({ id: "vaneck-rare-earth-and-strategic-metals-etf", ticker: "REM", name: "VanEck Rare Earth and Strategic Metals ETF", category: "equity" });
  expect(vaneck.title).toBe("VanEck Rare Earth and Strategic Metals ETF (REM) on Solana");
  expect(vaneck.description).toBe(`REM tokenized ETF on Solana: see the price chart and read AI research on Oren. ${agent}`);

  const long = seo.stockSeo({ id: "ftgc", ticker: "FTGC", name: "First Trust Global Tactical Commodity Strategy Fund", category: "etf" });
  expect(long.title).toBe("First Trust Global Tactical Commodity Strategy Fund (FTGC)");

  const pre = seo.stockSeo({ id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", category: "equity" });
  expect(pre.title).toBe("Kalshi on Solana: chart and AI research");
  expect(pre.description).toBe(`Kalshi on Solana: see the price chart and read AI research on Oren. ${agent}`);
  expect(`${pre.title} ${pre.description}`).not.toMatch(/stock|ETF/);

  for (const stock of [tesla, dram, dell, cloudflare, vaneck, long, pre]) {
    expect(rendered(stock.title).length).toBeLessThanOrEqual(65);
    expect(stock.description.length).toBeLessThanOrEqual(160);
    expect(`${stock.title} ${stock.description}`).not.toMatch(/—|\blive\b|real-time|tokens\.xyz|no SOL|free/i);
  }

  expect(seo.stockSeo({ id: "a b/c", ticker: "AB", name: "AB Corp" }).path).toBe("/app/stocks/a%20b%2Fc");
});

it("the sitemap lists public pages, published releases and each catalog stock once", () => {
  const entries = plain(seo.sitemapEntries({
    changelog: [{ slug: "first", date: "2026-11-01" }, { slug: "latest", date: "2026-11-20" }],
    stockIds: ["tesla", "nvidia", "tesla"],
  }));
  const urls = entries.map((entry) => entry.url);
  for (const path of ["/", "/agents", "/autonomous", "/token", "/roadmap", "/changelog", "/blog", "/blog/trade-tokenized-stocks-on-solana", "/blog/buy-tokenized-nvidia-tesla-stock-solana", "/blog/pre-ipo-tokenized-stocks-solana", "/blog/ai-trading-agent-tokenized-stocks-solana", "/blog/claude-stock-research-oren", "/blog/how-to-buy-tokenized-stocks", "/blog/what-is-an-ai-trading-agent", "/blog/what-are-tokenized-stocks", "/blog/buy-sp500-on-weekend", "/blog/tokenized-stock-split", "/blog/sell-if-nvidia-crashes", "/blog/nvidia-390-billion-supply-commitments", "/blog/send-tokenized-stock-solana", "/blog/jupiter-vs-titan-stock-swap", "/blog/tokenized-stocks-on-solana-list", "/blog/xstocks-vs-ondo-vs-backpack", "/blog/how-to-use-ai-for-stock-research", "/app/markets", "/app/calendar", "/wrapped", "/wrapped/crypto", "/wrapped/stocks"]) {
    expect(urls.includes(`https://oren.finance${path}`), path).toBeTruthy();
  }
  expect(entries.find((entry) => entry.url === "https://oren.finance/changelog")).toHaveProperty("lastModified", "2026-11-20");
  expect(entries.find((entry) => entry.url.endsWith("/changelog/first"))).toEqual({ url: "https://oren.finance/changelog/first", lastModified: "2026-11-01" });
  expect(urls.filter((url) => url.includes("/app/stocks/"))).toEqual(["https://oren.finance/app/stocks/tesla", "https://oren.finance/app/stocks/nvidia"]);
  expect(urls.some((url) => /\/app\/(settings|portfolio|vault)|\/connect\/|\/settings\//.test(url))).toBe(false);
  expect(new Set(urls).size).toBe(urls.length);
});

it("structured data cannot close its script tag and matches the visible page", () => {
  const hostile = { text: "</script><script>alert(1)</script>" };
  const serialized = seo.serializeJsonLd(hostile);
  expect(serialized.includes("<")).toBe(false);
  expect(JSON.parse(serialized)).toEqual(hostile);

  const crumbs = plain(seo.breadcrumbJsonLd([
    { name: "Oren", path: "/" },
    { name: "Blog", path: "/blog" },
    { name: "What are tokenized stocks? How they work on Solana", path: "/blog/what-are-tokenized-stocks" },
  ]));
  expect(crumbs["@type"]).toBe("BreadcrumbList");
  expect(crumbs.itemListElement?.map((item) => item.item)).toEqual([
    "https://oren.finance/",
    "https://oren.finance/blog",
    "https://oren.finance/blog/what-are-tokenized-stocks",
  ]);

  const faq = plain(seo.faqJsonLd([{ question: "What is Oren?", answer: "A trading terminal." }]));
  expect(faq["@type"]).toBe("FAQPage");
  expect(faq.mainEntity).toEqual([{ "@type": "Question", name: "What is Oren?", acceptedAnswer: { "@type": "Answer", text: "A trading terminal." } }]);

  const site = plain(seo.siteJsonLd());
  const organization = site["@graph"].find((node) => node["@type"] === "Organization");
  expect(organization).toHaveProperty("name", "Oren");
  expect(organization).toHaveProperty("alternateName", "Oren Finance");
  expect(organization).toHaveProperty("sameAs", ["https://x.com/orenfinance_", "https://t.me/orendotfinance"]);
  expect(organization).toHaveProperty("logo.url", "https://oren.finance/icon-512.png");
  const website = site["@graph"].find((node) => node["@type"] === "WebSite");
  expect(website).toHaveProperty("alternateName", "Oren Finance");
  expect(website).toHaveProperty("description", seo.DEFAULT_DESCRIPTION);

  const wrapped = plain(seo.wrappedJsonLd({ path: "/wrapped/crypto", name: "Oren Crypto Wrapped", description: "Your year.", image: "/wrapped/og", faq: [{ question: "Free?", answer: "Yes." }] }));
  const types = wrapped["@graph"].map((node) => node["@type"]);
  expect(types).toEqual(["WebApplication", "BreadcrumbList", "FAQPage"]);
  expect(wrapped["@graph"][0]).toHaveProperty("url", "https://oren.finance/wrapped/crypto");
  expect(wrapped["@graph"][0]).toHaveProperty("offers.price", "0");
  expect(wrapped["@graph"][1].itemListElement?.map((item) => item.item)).toEqual(["https://oren.finance/", "https://oren.finance/wrapped", "https://oren.finance/wrapped/crypto"]);

  const entry = { slug: "gas", title: "Gas", summary: "Covered.", date: "2026-11-25" };
  const local = plain(seo.changelogJsonLd({ ...entry, image: "/changelog/poster.webp" }));
  expect(local["@type"]).toBe("BlogPosting");
  expect(local.url).toBe("https://oren.finance/changelog/gas");
  expect(local.datePublished).toBe("2026-11-25T12:00:00Z");
  expect(local.image).toEqual(["https://oren.finance/changelog/poster.webp"]);
  expect(plain(seo.changelogJsonLd({ ...entry, image: "https://media.example.com/p.jpg" })).image).toEqual(["https://media.example.com/p.jpg"]);
  expect(plain(seo.changelogJsonLd(entry)).image).toEqual(["https://oren.finance/opengraph-image.png"]);
});

it("only one listing per ticker with a real market is indexed, deepest first", () => {
  const catalog = [
    { id: "core-scientific", ticker: "CORZ", name: "Core Scientific", liquidityUsd: 0.24 },
    { id: "stock-f4ucqqnk", ticker: "CORZ", name: "Core Scientific", liquidityUsd: 0 },
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", liquidityUsd: 6_600_000 },
    { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies", liquidityUsd: 54_000 },
    { id: "dell-old", ticker: "dell", name: "Dell Technologies", liquidityUsd: 9_000 },
    { id: "toyota", ticker: "TM", name: "Toyota", liquidityUsd: 79 },
    { id: "planet-labs", ticker: "PL", name: "Planet Labs" },
    { id: "stock-aq2zxuhq", ticker: "PL", name: "Planet Labs", liquidityUsd: 0 },
  ];
  expect(plain(seo.indexedStocks(catalog)).map((stock) => stock.id)).toEqual(["nvidia", "stock-cfdp5ssu"]);

  const index = { index: true, follow: true };
  const hidden = { index: false, follow: true };
  const indexing = (id: string) => plain(seo.stockIndexing(catalog.find((stock) => stock.id === id)!, catalog));
  expect(indexing("nvidia")).toEqual({ canonicalId: "nvidia", robots: index });
  // The deeper listing is canonical. A generated id is published under the company name.
  expect(indexing("dell-old")).toEqual({ canonicalId: "dell-technologies", robots: index });
  // Equal (empty) markets fall back to the readable id.
  expect(indexing("stock-aq2zxuhq")).toEqual({ canonicalId: "planet-labs", robots: index });
  expect(indexing("planet-labs")).toEqual({ canonicalId: "planet-labs", robots: hidden });
  expect(indexing("toyota")).toEqual({ canonicalId: "toyota", robots: hidden });
  // The catalog entry wins over a different ticker from the detail endpoint.
  expect(plain(seo.stockIndexing({ id: "stock-f4ucqqnk", ticker: "CORZON", name: "Core Scientific (Ondo Tokenized)", liquidityUsd: 0 }, catalog))).toEqual({ canonicalId: "core-scientific", robots: index });
  // Without a catalog the page stays indexable under its own id.
  expect(plain(seo.stockIndexing(catalog[5], []))).toEqual({ canonicalId: "toyota", robots: index });
  // Kalshi is a venue filed under a pre-* id. A pre-IPO company with a real name is not.
  const kalshi = { id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", liquidityUsd: 800_000 };
  expect(plain(seo.stockIndexing(kalshi, [kalshi]))).toEqual({ canonicalId: "pre-prelwgkk", robots: hidden });
  expect(plain(seo.stockIndexing(kalshi, []))).toEqual({ canonicalId: "pre-prelwgkk", robots: hidden });
  expect(plain(seo.indexedStocks([...catalog, kalshi])).map((stock) => stock.id)).toEqual(["nvidia", "stock-cfdp5ssu"]);
});

it("the sitemap lists a stock only when that page canonicalizes to itself", () => {
  const catalog = [
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", liquidityUsd: 6_000_000 },
    { id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf", liquidityUsd: 240_000 },
    { id: "solana-NETqruv6", ticker: "SOLANA-NETQRUV6", name: "solana-NETqruv6", liquidityUsd: 199_000 },
    { id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", liquidityUsd: 800_000 },
    { id: "toyota", ticker: "TM", name: "Toyota", liquidityUsd: 79 },
  ];
  const resolve = (stock: seo.CatalogStock): seo.CatalogStock | undefined =>
    stock.id === "solana-NETqruv6"
      ? { id: "cloudflare", ticker: "NETON", name: "Cloudflare (Ondo Tokenized)", category: "equity", liquidityUsd: 199_000 }
      : undefined;
  expect(seo.canonicalStockIds(catalog, resolve)).toEqual(["nvidia", "roundhill-memory-etf", "cloudflare"]);
});

it("indexes a quoted stock under the liquidity floor and still skips empty, pre- and duplicate urls", () => {
  const catalog = [
    { id: "toyota", ticker: "TM", name: "Toyota", liquidityUsd: 93, priceUsd: 211 },
    { id: "toyota-old", ticker: "TM", name: "Toyota", liquidityUsd: 1, priceUsd: 200 },
    { id: "galaxy-digital", ticker: "GLXY", name: "Galaxy Digital", liquidityUsd: 0.27, priceUsd: 9.9 },
    { id: "booking", ticker: "BKNG", name: "Booking" },
    { id: "pre-prelwgkk", ticker: "KALSHI", name: "Kalshi", liquidityUsd: 800_000, priceUsd: 12 },
  ];
  const index = { index: true, follow: true };
  const hidden = { index: false, follow: true };
  expect(plain(seo.indexedStocks(catalog)).map((stock) => stock.id)).toEqual(["toyota", "galaxy-digital"]);
  expect(plain(seo.stockIndexing(catalog[0], catalog))).toEqual({ canonicalId: "toyota", robots: index });
  expect(plain(seo.stockIndexing(catalog[1], catalog))).toEqual({ canonicalId: "toyota", robots: index });
  expect(plain(seo.stockIndexing(catalog[3], catalog))).toEqual({ canonicalId: "booking", robots: hidden });
  expect(plain(seo.stockIndexing(catalog[4], catalog))).toEqual({ canonicalId: "pre-prelwgkk", robots: hidden });
  expect(seo.canonicalStockIds(catalog, () => undefined)).toEqual(["toyota", "galaxy-digital"]);
  expect(seo.stockSeo(catalog[0]).title).toBe("Toyota tokenized stock (TM) on Solana: AI research");
});

it("related stocks prefer the same sector, issuer or fund type, then the highest volume", () => {
  const indexed = [
    { id: "nvidia", ticker: "NVDA", name: "NVIDIA", category: "equity", sectorId: "informationTechnology", volumeUsd: 9_000_000 },
    { id: "apple", ticker: "AAPL", name: "Apple", category: "equity", sectorId: "informationTechnology", volumeUsd: 500_000 },
    { id: "amd", ticker: "AMD", name: "AMD", category: "equity", sectorId: "informationTechnology", volumeUsd: 800_000 },
    { id: "tesla", ticker: "TSLA", name: "Tesla", category: "equity", sectorId: "consumerDiscretionary", volumeUsd: 20_000_000 },
    { id: "ondo-etf", ticker: "SOXL", name: "Direxion Daily Semi Bull 3X ETF (Ondo Tokenized)", category: "etf", volumeUsd: 10_000 },
    { id: "dram", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf", volumeUsd: 80_000 },
    { id: "qqq", ticker: "QQQ", name: "Invesco QQQ", category: "etf", volumeUsd: 40_000 },
    { id: "mint", ticker: "MINT", name: "mint", category: "equity", volumeUsd: 99_000_000 },
  ];
  const ids = (stock: { id: string; category?: string; sectorId?: string; issuers?: string[] }) =>
    plain(seo.relatedStocks(stock, indexed, 4)).map((item) => item.id);

  expect(ids({ id: "nvidia", category: "equity", sectorId: "informationTechnology" })).toEqual(["amd", "apple", "tesla", "dram"]);
  expect(ids({ id: "dram", category: "etf" })).toEqual(["qqq", "ondo-etf", "tesla", "nvidia"]);
  expect(ids({ id: "ondo-etf", category: "etf", issuers: ["Ondo"] })).toEqual(["dram", "qqq", "tesla", "nvidia"]);
  expect(ids({ id: "cloudflare", category: "equity", issuers: ["Ondo"] })).toEqual(["ondo-etf", "tesla", "nvidia", "amd"]);
  expect(ids({ id: "missing", category: "equity" })).not.toContain("mint");
});

it("reads an xStock symbol from the catalog logo and ignores mint filenames", () => {
  const logo = "https://api.tokens.xyz/logos/xstocks/NVDAx.png";
  expect(listedTokenSymbols({ ticker: "NVDA", variants: [{ symbol: "NVDA" }], logoUrl: logo })).toEqual(["NVDAx", "NVDA"]);
  expect(tokenSymbolLine({ ticker: "NVDA", variants: [{ symbol: "NVDA" }], logoUrl: logo })).toBe("Token symbols: NVDAx and NVDA");
  expect(listedTokenSymbols({
    ticker: "DRAM",
    variants: [{ symbol: "DRAM" }],
    logoUrl: "https://storage.googleapis.com/tokens-asset-logos-prd/solana/DRAMjSWR7HRfJKjRkvQWYL2bcaejaVhuxEcjf4pAY4Cw.webp",
  })).toEqual(["DRAM"]);
  expect(tokenSymbolLine({ ticker: "SPCX", logoUrl: "https://api.tokens.xyz/logos/prestocks/spacex.png" })).toBeUndefined();
});

it("raw catalog codes stay out of the sitemap unless the company name can replace them", () => {
  const hidden = { index: false, follow: true };
  const index = { index: true, follow: true };
  const anduril = { id: "pre-prestj4y", ticker: "ANDURIL", name: "Anduril", liquidityUsd: 372_000, priceUsd: 131 };
  const dell = { id: "stock-cfdp5ssu", ticker: "DELL", name: "Dell Technologies", liquidityUsd: 54_000, priceUsd: 140 };
  const cake = { id: "cheescake-factory", ticker: "CAKE", name: "Cheesecake Factory", liquidityUsd: 54_000, priceUsd: 50 };
  const wendy = { id: "wendy-s", ticker: "WEN", name: "Wendy's", liquidityUsd: 90_000, priceUsd: 9 };
  const ghost = { id: "stock-ztay65fc", ticker: "STOCK-ZTAY65FC", name: "stock-ztay65fc", priceUsd: 379 };
  const mint = { id: "solana-NETqruv6", ticker: "SOLANA-NETQRUV6", name: "solana-NETqruv6", liquidityUsd: 199_000, priceUsd: 200 };
  const cloudflare = { id: "cloudflare", ticker: "NETON", name: "Cloudflare (Ondo Tokenized)", liquidityUsd: 199_000, priceUsd: 200 };
  const catalog = [anduril, dell, cake, wendy, ghost, mint];

  expect(isRawCode("pre-prestj4y")).toBe(true);
  expect(isRawCode("stock-cfdp5ssu")).toBe(true);
  expect(isRawCode("solana-NETqruv6")).toBe(true);
  expect(isRawCode("wendy-s")).toBe(false);
  expect(publicStockSlug(anduril, catalog)).toBe("anduril");
  expect(publicStockSlug(dell, catalog)).toBe("dell-technologies");
  expect(publicStockSlug(cake, catalog)).toBe("cheesecake-factory");
  expect(publicStockSlug(wendy, catalog)).toBe("wendy-s");
  expect(publicStockSlug(ghost, catalog)).toBe("stock-ztay65fc");
  expect(plain(seo.stockIndexing(anduril, catalog))).toEqual({ canonicalId: "anduril", robots: index });
  expect(plain(seo.stockIndexing(ghost, catalog))).toEqual({ canonicalId: "stock-ztay65fc", robots: hidden });
  expect(plain(seo.stockIndexing(wendy, catalog))).toEqual({ canonicalId: "wendy-s", robots: index });
  expect(redirectStockSlug("cheescake-factory", "cheesecake-factory")).toBe("cheesecake-factory");
  expect(redirectStockSlug("stock-cfdp5ssu", "dell-technologies")).toBe("dell-technologies");
  expect(redirectStockSlug("wendy-s", "wendy-s")).toBeUndefined();
  expect(redirectStockSlug("TSLA", "tesla")).toBeUndefined();

  expect(seo.canonicalStockIds(catalog, (stock) => stock.id === mint.id ? cloudflare : undefined)).toEqual([
    "anduril",
    "cloudflare",
    "wendy-s",
    "dell-technologies",
    "cheesecake-factory",
  ]);

  const listed = seo.listedStocks(catalog, (stock) => stock.id === mint.id ? cloudflare : undefined);
  const links = directoryLinks(listed);
  expect(links.map((link) => link.slug)).toEqual(["cheesecake-factory", "cloudflare", "dell-technologies", "wendy-s", "anduril"]);
  expect(links.map((link) => link.group)).toEqual(["Stocks", "Stocks", "Stocks", "Stocks", "Pre-IPO"]);
  expect(links.some((link) => isRawCode(link.slug))).toBe(false);
  expect(popularStocks(listed, 2).map((link) => link.slug)).toEqual(["anduril", "cloudflare"]);

  const introWords = MARKETS_INTRO.split(/\s+/).filter(Boolean);
  expect(introWords.length).toBeGreaterThanOrEqual(80);
  expect(introWords.length).toBeLessThanOrEqual(100);
  expect(MARKETS_INTRO).not.toMatch(/—|live|Tokens/i);
  expect(MARKETS_FAQ.map((item) => item.question)).toEqual([
    "What is a tokenized stock?",
    "Who can buy a tokenized stock?",
    "How are prices shown?",
  ]);
  expect(JSON.stringify(MARKETS_FAQ)).not.toMatch(/—|\blive\b|United States|Tokens/i);
  const ld = plain(marketsJsonLd(links.map((link) => ({ slug: link.slug, name: link.stock.name, ticker: link.stock.ticker }))));
  expect(ld["@graph"].map((node) => node["@type"])).toEqual(["ItemList", "FAQPage"]);
  expect(ld["@graph"][0]?.itemListElement).toHaveLength(5);
  expect(ld["@graph"][0]?.itemListElement?.[0]?.url).toBe("https://oren.finance/app/stocks/cheesecake-factory");
});

it("stock questions come from catalog facts and match the structured data", () => {
  expect(seo.variantIssuer({ name: "Nvidia - Backpack Securities", symbol: "NVDA", issuer: "NVDA" })).toBe("Backpack Securities");
  expect(seo.variantIssuer({ name: "SpaceX - Backpack Securities", symbol: "SPCX", issuer: "Backpack Securities" })).toBe("Backpack Securities");
  expect(seo.variantIssuer({ name: "SP500 xStock", symbol: "SPYx" })).toBe("xStocks");
  expect(seo.variantIssuer({ name: "Direxion Daily Semi Bull 3X ETF (Ondo Tokenized)", symbol: "SOXLON" })).toBe("Ondo");
  expect(seo.variantIssuer({ name: "Mystery", symbol: "M" })).toBe(undefined);

  const faq = plain(seo.stockFaq({
    name: "NVIDIA", ticker: "NVDA", category: "equity", priceUsd: 131.2588, change24hPct: -2.745,
    retrievedAt: "2026-12-07T13:49:28.709Z", platformFeeBps: 50, issuers: ["Backpack Securities"],
  }));
  expect(faq.map((item) => item.question)).toEqual([
    "What is tokenized NVIDIA?",
    "How do I buy NVDA on Solana?",
    "Can I buy NVIDIA with USDC or SOL on Oren?",
    "What is the NVDA price on Solana?",
  ]);
  expect(faq[2].answer).toMatch(/pay for NVIDIA in USDC/);
  expect(faq[2].answer).toMatch(/0\.5% platform fee in USDC/);
  expect(faq[2].answer).toMatch(/covers the Solana network fee when you review and sign the trade in Oren/);
  expect(faq[2].answer).not.toMatch(/free|no SOL needed|needs some SOL/i);
  expect(plain(seo.stockFaq({ name: "NVIDIA", ticker: "NVDA", platformFeeBps: 0, issuers: [] }))[2].answer).not.toMatch(/0\.5%/);
  expect(descriptionSentence("The fund invests in U.S. Treasury securities. It tracks an index.")).toBe("The fund invests in U.S. Treasury securities.");
  expect(descriptionSentence("NVIDIA Corp. designs graphics processors. More stays out.")).toBe("NVIDIA Corp. designs graphics processors.");
  expect(faq[0].answer).toMatch(/track the price of NVIDIA \(NVDA\) shares\. Oren lists a version from Backpack Securities\./);
  expect(faq[3].answer).toBe("On December 7, 2026, tokenized NVIDIA traded at $131.26, down 2.75% over 24 hours. Prices on this page refresh regularly and can differ from the price you get at signing.");
  expect(JSON.stringify(faq)).not.toMatch(/Tokens|live/i);

  const issuer = plain(seo.stockFaq({ name: "Cloudflare (Ondo Tokenized)", ticker: "NETON", issuers: ["Ondo"] }));
  expect(issuer[0].question).toBe("What is tokenized Cloudflare?");
  expect(issuer[0].answer).toMatch(/Cloudflare \(NETON\) shares/);

  const pre = plain(seo.stockFaq({ id: "pre-pre8arem", name: "Polymarket", ticker: "POLYMARKET", priceUsd: 2, retrievedAt: "2026-12-07T13:49:28.709Z", issuers: [] }));
  expect(pre[0].question).toBe("What is Polymarket on Solana?");
  expect(pre[0].answer).not.toMatch(/tokenized stock|share/);
  expect(pre[3].answer).toMatch(/was priced at \$2\.00/);
  expect(pre[3].answer).toMatch(/Prices on this page refresh regularly/);
  expect(pre[2].question).toBe("Can I buy Polymarket with USDC or SOL on Oren?");
  expect(seo.stockFaq({ name: "X", ticker: "X", issuers: [] }).length).toBe(3);
  expect(plain(seo.stockFaq({ name: "X", ticker: "X", issuers: [] }))[2].question).toBe("Can I buy X with USDC or SOL on Oren?");
  expect(plain(seo.stockFaq({ name: "SPDR S&P 500 ETF", ticker: "SPY", issuers: ["A", "B", "C"] }))[0].answer).toMatch(/ETF shares\. Oren lists versions from A, B and C\./);

  const ld = plain(seo.stockJsonLd({ path: "/app/stocks/nvidia", name: "NVIDIA", faq }));
  expect(ld["@graph"].map((node) => node["@type"])).toEqual(["BreadcrumbList", "FAQPage"]);
  expect(ld["@graph"][0].itemListElement?.map((item) => item.item)).toEqual(["https://oren.finance/", "https://oren.finance/app/markets", "https://oren.finance/app/stocks/nvidia"]);
  expect(ld["@graph"][1].mainEntity?.map((item) => item.name)).toEqual(faq.map((item) => item.question));
});
