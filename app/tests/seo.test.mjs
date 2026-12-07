import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { loadSeo, plain } from "./support/load-seo.mjs";

const production = loadSeo({ NEXT_PUBLIC_DEPLOYMENT_ENV: "production" });
const preview = loadSeo({ NEXT_PUBLIC_DEPLOYMENT_ENV: "preview" });

test("production and local builds are indexable; preview builds are hidden from crawlers", () => {
  assert.equal(loadSeo({}).isIndexable(), true);
  assert.equal(production.isIndexable(), true);
  assert.equal(preview.isIndexable(), false);

  assert.equal(production.siteRobots(), undefined);
  assert.deepEqual(plain(preview.siteRobots()), { index: false, follow: false });

  assert.deepEqual(plain(production.robotsRules()), {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: "https://oren.finance/sitemap.xml",
  });
  assert.deepEqual(plain(preview.robotsRules()), { rules: { userAgent: "*", disallow: "/" } });

  const page = { title: "Roadmap", description: "What comes next.", path: "/roadmap" };
  assert.deepEqual(plain(production.pageMetadata(page).robots), { index: true, follow: true });
  assert.deepEqual(plain(preview.pageMetadata(page).robots), { index: false, follow: false });
});

test("pages that set social metadata keep the site image, canonical url and large card", () => {
  const metadata = production.pageMetadata({ title: "Roadmap", description: "What comes next.", path: "/roadmap" });
  assert.equal(metadata.title, "Roadmap");
  assert.equal(metadata.alternates.canonical, "/roadmap");
  assert.equal(metadata.openGraph.url, "/roadmap");
  assert.equal(metadata.openGraph.siteName, "Oren");
  assert.equal(metadata.openGraph.type, "website");
  assert.deepEqual(plain(metadata.openGraph.images), [plain(production.DEFAULT_OG_IMAGE)]);
  // Next fills og:title and the Twitter card from the page title and the og image.
  assert.equal(Object.hasOwn(metadata.openGraph, "title"), false);
  assert.equal(Object.hasOwn(metadata.twitter, "images"), false);
  assert.deepEqual(plain(metadata.twitter), { card: "summary_large_image", site: "@orenfinance_" });

  const segment = production.pageMetadata({ title: "Agents", description: "d", path: "/agents", image: "segment" });
  assert.equal(Object.hasOwn(segment.openGraph, "images"), false);

  const article = production.pageMetadata({ title: "Release", description: "d", path: "/changelog/release", socialTitle: "Release", article: { publishedTime: "2026-11-20T12:00:00Z" } });
  assert.equal(article.openGraph.type, "article");
  assert.equal(article.openGraph.publishedTime, "2026-11-20T12:00:00Z");
  assert.equal(article.openGraph.title, "Release");

  const unknownUrl = production.pageMetadata({ title: "Tokenized stock", description: "d" });
  assert.equal(Object.hasOwn(unknownUrl, "alternates"), false);
  assert.equal(Object.hasOwn(unknownUrl.openGraph, "url"), false);
});

test("the default social image constants match the committed image", async () => {
  const image = production.DEFAULT_OG_IMAGE;
  const meta = await sharp(readFileSync(new URL("../app/opengraph-image.png", import.meta.url))).metadata();
  assert.equal(meta.width, image.width);
  assert.equal(meta.height, image.height);
  assert.equal(readFileSync(new URL("../app/opengraph-image.alt.txt", import.meta.url), "utf8"), image.alt);

  for (const [file, size] of [["../app/apple-icon.png", 180], ["../public/icon-192.png", 192], ["../public/icon-512.png", 512]]) {
    const icon = await sharp(readFileSync(new URL(file, import.meta.url))).metadata();
    assert.equal(icon.width, size, file);
    assert.equal(icon.height, size, file);
    assert.equal(icon.hasAlpha, false, `${file} must be opaque; iOS fills transparency with black`);
  }
});

test("stock pages name the company, ticker and tokenized asset", () => {
  const tesla = production.stockSeo({ id: "tesla", ticker: "TSLA", name: "Tesla", category: "equity" });
  assert.deepEqual(plain(tesla), {
    title: "Tesla (TSLA) tokenized stock price",
    description: "Live Tesla (TSLA) price, chart, liquidity and AI research. Trade the tokenized stock on Solana with Oren.",
    path: "/app/stocks/tesla",
  });

  assert.equal(production.stockSeo({ id: "roundhill-memory-etf", ticker: "DRAM", name: "Roundhill Memory ETF", category: "etf" }).title, "Roundhill Memory ETF (DRAM) tokenized ETF price");
  assert.equal(production.stockSeo({ id: "x", ticker: "SPX", name: "S&P 500", category: "index" }).title, "S&P 500 (SPX) tokenized index price");
  assert.equal(production.stockSeo({ id: "tsla", ticker: "TSLA", name: "TSLA" }).title, "TSLA tokenized stock price");

  const ondo = production.stockSeo({ id: "stock-isrsjecp", ticker: "SOXLON", name: "Direxion Daily Semi Bull 3X ETF (Ondo Tokenized)", category: "equity" });
  assert.equal(ondo.title, "Direxion Daily Semi Bull 3X ETF (Ondo Tokenized) (SOXLON) price");
  assert.match(ondo.description, /Trade it on Solana with Oren\.$/);

  assert.equal(production.stockSeo({ id: "a b/c", ticker: "AB", name: "AB Corp" }).path, "/app/stocks/a%20b%2Fc");
});

test("the sitemap lists public pages, published releases and each catalog stock once", () => {
  const entries = plain(production.sitemapEntries({
    changelog: [{ slug: "first", date: "2026-11-01" }, { slug: "latest", date: "2026-11-20" }],
    stockIds: ["tesla", "nvidia", "tesla"],
  }));
  const urls = entries.map((entry) => entry.url);
  for (const path of ["/", "/agents", "/autonomous", "/token", "/roadmap", "/changelog", "/blog", "/blog/trade-tokenized-stocks-on-solana", "/blog/buy-sp500-on-weekend", "/blog/tokenized-stock-split", "/blog/sell-if-nvidia-crashes", "/blog/nvidia-390-billion-supply-commitments", "/blog/send-tokenized-stock-solana", "/blog/jupiter-vs-titan-stock-swap", "/app/markets", "/wrapped", "/wrapped/crypto", "/wrapped/stocks"]) {
    assert.ok(urls.includes(`https://oren.finance${path}`), path);
  }
  assert.equal(entries.find((entry) => entry.url === "https://oren.finance/changelog").lastModified, "2026-11-20");
  assert.deepEqual(entries.find((entry) => entry.url.endsWith("/changelog/first")), { url: "https://oren.finance/changelog/first", lastModified: "2026-11-01" });
  assert.deepEqual(urls.filter((url) => url.includes("/app/stocks/")), ["https://oren.finance/app/stocks/tesla", "https://oren.finance/app/stocks/nvidia"]);
  assert.equal(urls.some((url) => /\/app\/(settings|portfolio|vault|calendar)|\/connect\/|\/settings\//.test(url)), false);
  assert.equal(new Set(urls).size, urls.length);
});

test("structured data cannot close its script tag and matches the visible page", () => {
  const hostile = { text: "</script><script>alert(1)</script>" };
  const serialized = production.serializeJsonLd(hostile);
  assert.equal(serialized.includes("<"), false);
  assert.deepEqual(JSON.parse(serialized), hostile);

  const faq = plain(production.faqJsonLd([{ question: "What is Oren?", answer: "A trading terminal." }]));
  assert.equal(faq["@type"], "FAQPage");
  assert.deepEqual(faq.mainEntity, [{ "@type": "Question", name: "What is Oren?", acceptedAnswer: { "@type": "Answer", text: "A trading terminal." } }]);

  const site = plain(production.siteJsonLd());
  const organization = site["@graph"].find((node) => node["@type"] === "Organization");
  assert.deepEqual(organization.sameAs, ["https://x.com/orenfinance_", "https://t.me/orendotfinance"]);
  assert.equal(organization.logo.url, "https://oren.finance/icon-512.png");

  const wrapped = plain(production.wrappedJsonLd({ path: "/wrapped/crypto", name: "Oren Crypto Wrapped", description: "Your year.", image: "/wrapped/og", faq: [{ question: "Free?", answer: "Yes." }] }));
  const types = wrapped["@graph"].map((node) => node["@type"]);
  assert.deepEqual(types, ["WebApplication", "BreadcrumbList", "FAQPage"]);
  assert.equal(wrapped["@graph"][0].url, "https://oren.finance/wrapped/crypto");
  assert.equal(wrapped["@graph"][0].offers.price, "0");
  assert.deepEqual(wrapped["@graph"][1].itemListElement.map((item) => item.item), ["https://oren.finance/", "https://oren.finance/wrapped", "https://oren.finance/wrapped/crypto"]);

  const entry = { slug: "gas", title: "Gas", summary: "Covered.", date: "2026-11-25" };
  const local = plain(production.changelogJsonLd({ ...entry, image: "/changelog/poster.webp" }));
  assert.equal(local["@type"], "BlogPosting");
  assert.equal(local.url, "https://oren.finance/changelog/gas");
  assert.equal(local.datePublished, "2026-11-25T12:00:00Z");
  assert.deepEqual(local.image, ["https://oren.finance/changelog/poster.webp"]);
  assert.deepEqual(plain(production.changelogJsonLd({ ...entry, image: "https://media.example.com/p.jpg" })).image, ["https://media.example.com/p.jpg"]);
  assert.deepEqual(plain(production.changelogJsonLd(entry)).image, ["https://oren.finance/opengraph-image.png"]);
});

test("only one listing per ticker with a real market is indexed, deepest first", () => {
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
  assert.deepEqual(plain(production.indexedStocks(catalog)).map((stock) => stock.id), ["nvidia", "stock-cfdp5ssu"]);

  const index = { index: true, follow: true };
  const hidden = { index: false, follow: true };
  const indexing = (id) => plain(production.stockIndexing(catalog.find((stock) => stock.id === id), catalog));
  assert.deepEqual(indexing("nvidia"), { canonicalId: "nvidia", robots: index });
  // The deeper listing of a ticker is canonical even under a generated id.
  assert.deepEqual(indexing("dell-old"), { canonicalId: "stock-cfdp5ssu", robots: index });
  // Equal (empty) markets fall back to the readable id.
  assert.deepEqual(indexing("stock-aq2zxuhq"), { canonicalId: "planet-labs", robots: index });
  assert.deepEqual(indexing("planet-labs"), { canonicalId: "planet-labs", robots: hidden });
  assert.deepEqual(indexing("toyota"), { canonicalId: "toyota", robots: hidden });
  // The catalog entry wins over a different ticker from the detail endpoint.
  assert.deepEqual(plain(production.stockIndexing({ id: "stock-f4ucqqnk", ticker: "CORZON", name: "Core Scientific (Ondo Tokenized)", liquidityUsd: 0 }, catalog)), { canonicalId: "core-scientific", robots: index });
  // Without a catalog the page stays indexable under its own id.
  assert.deepEqual(plain(production.stockIndexing(catalog[5], [])), { canonicalId: "toyota", robots: index });
});

test("stock pages link to their liquidity neighbours", () => {
  const indexed = Array.from({ length: 10 }, (_, index) => ({ id: `s${index}`, ticker: `T${index}`, name: `S${index}` }));
  const ids = (id) => plain(production.relatedStocks(id, indexed, 4)).map((stock) => stock.id);
  assert.deepEqual(ids("s0"), ["s1", "s2", "s3", "s4"]);
  assert.deepEqual(ids("s5"), ["s3", "s4", "s6", "s7"]);
  assert.deepEqual(ids("s9"), ["s5", "s6", "s7", "s8"]);
  assert.deepEqual(ids("unlisted"), ["s0", "s1", "s2", "s3"]);
});

test("stock questions come from catalog facts and match the structured data", () => {
  assert.equal(production.variantIssuer({ name: "Nvidia - Backpack Securities", symbol: "NVDA", issuer: "NVDA" }), "Backpack Securities");
  assert.equal(production.variantIssuer({ name: "SpaceX - Backpack Securities", symbol: "SPCX", issuer: "Backpack Securities" }), "Backpack Securities");
  assert.equal(production.variantIssuer({ name: "SP500 xStock", symbol: "SPYx" }), "xStocks");
  assert.equal(production.variantIssuer({ name: "Direxion Daily Semi Bull 3X ETF (Ondo Tokenized)", symbol: "SOXLON" }), "Ondo");
  assert.equal(production.variantIssuer({ name: "Mystery", symbol: "M" }), undefined);

  const faq = plain(production.stockFaq({
    name: "NVIDIA", ticker: "NVDA", category: "equity", priceUsd: 131.2588, change24hPct: -2.745,
    source: "Tokens.xyz", retrievedAt: "2026-12-07T13:49:28.709Z", issuers: ["Backpack Securities"],
  }));
  assert.deepEqual(faq.map((item) => item.question), ["What is tokenized NVIDIA?", "How do I buy NVDA on Solana?", "What is the NVDA price on Solana?"]);
  assert.match(faq[0].answer, /track the price of NVIDIA \(NVDA\) shares\. Oren lists a version from Backpack Securities\./);
  assert.equal(faq[2].answer, "On December 7, 2026, tokenized NVIDIA traded at $131.26, down 2.75% over 24 hours, according to Tokens.xyz. The price on this page updates live.");
  assert.equal(production.stockFaq({ name: "X", ticker: "X", issuers: [] }).length, 2);
  assert.match(plain(production.stockFaq({ name: "SPDR S&P 500 ETF", ticker: "SPY", issuers: ["A", "B", "C"] }))[0].answer, /ETF shares\. Oren lists versions from A, B and C\./);

  const ld = plain(production.stockJsonLd({ path: "/app/stocks/nvidia", name: "NVIDIA", faq }));
  assert.deepEqual(ld["@graph"].map((node) => node["@type"]), ["BreadcrumbList", "FAQPage"]);
  assert.deepEqual(ld["@graph"][0].itemListElement.map((item) => item.item), ["https://oren.finance/", "https://oren.finance/app/markets", "https://oren.finance/app/stocks/nvidia"]);
  assert.deepEqual(ld["@graph"][1].mainEntity.map((item) => item.name), faq.map((item) => item.question));
});
