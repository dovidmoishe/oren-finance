import type { Metadata, MetadataRoute } from "next";
import { joinList, usdcOrSolFaq } from "./seo-stock-facts";
import { stockResearchAnswer, type SeoStockAnalysis } from "./seo-stock-research";
import { isNonEquityListing, isRawCode, publicStockSlug } from "./seo-slug";
import { isPreListing, stockDescription, stockDisplayName, stockLabel, stockTitle } from "./seo-stock";

// Search and social metadata shared by the marketing pages and the public market pages.
// No server-only imports, so tests can load it on its own.

export const SITE_URL = "https://oren.finance";
export const SITE_NAME = "Oren";
export const X_HANDLE = "@orenfinance_";
/**
 * Public profiles linked from the site. The source repository is private and
 * is not linked anywhere on the site, so it is not listed here.
 */
export const SOCIAL_PROFILES = ["https://x.com/orenfinance_", "https://t.me/orendotfinance"];

/** Root layout title template. Absolute titles opt out. */
export const TITLE_TEMPLATE = `%s | ${SITE_NAME}`;

/** The title a child page shows in the document and, when passed as socialTitle, on social cards. */
export function withSiteName(title: string) {
  return TITLE_TEMPLATE.replace("%s", title);
}

export const HOME_TITLE = "Oren: AI stock research and trading agent on Solana";
export const DEFAULT_DESCRIPTION =
  "Oren is an AI terminal for tokenized stocks on Solana. Research stocks with AI, and connect an agent that trades inside limits you set.";

export const AGENTS_TITLE = "Connect Claude or Cursor to tokenized stock research";
export const AGENTS_DESCRIPTION =
  "Connect Claude, Cursor, Codex or Grok Bot to research tokenized stocks on Solana. Agent trading inside limits you set is rolling out with a waitlist.";

export const AUTONOMOUS_TITLE = "AI trading agent for tokenized stocks on Solana";
export const AUTONOMOUS_DESCRIPTION =
  "Research tokenized stocks on Solana, then let an AI trading agent trade inside limits you set. Agent trading on rules is rolling out. Join the waitlist.";

export const TOKEN_TITLE = "$OREN token: holder access and utility";
export const TOKEN_DESCRIPTION =
  "$OREN is Oren's token on Solana. Holdings will set membership access and usage allowances, which are not available yet. The address is on this page.";

export const ROADMAP_TITLE = "Oren roadmap: what shipped and what is next";
export const ROADMAP_DESCRIPTION =
  "What Oren has shipped and what comes next, including autonomous trading on a waitlist, subscription tiers, and the Oren app on Seeker and the App Store.";

export type SocialImage = { url: string; alt: string; width?: number; height?: number };

/**
 * app/opengraph-image.png. Metadata merges shallowly, so a page that sets `openGraph`
 * drops the inherited file image unless it passes one again. pageMetadata does that.
 */
export const DEFAULT_OG_IMAGE: SocialImage = {
  url: "/opengraph-image.png",
  width: 1672,
  height: 941,
  alt: "Oren: a sunlit river valley with terraced hills and distant mountains.",
};

/** Organization logo and manifest icon, rendered from app/icon.svg. */
export const LOGO = { url: "/icon-512.png", width: 512, height: 512 };

const INDEX = { index: true, follow: true };
/** Personal or signed-in surfaces: keep them out of results, but let crawlers follow links out. */
export const PRIVATE_ROBOTS = { index: false, follow: true };
const PREVIEW_ROBOTS = { index: false, follow: false };

/**
 * Preview images are built with NEXT_PUBLIC_DEPLOYMENT_ENV=preview. Production builds
 * default to "production" in apps/web/Dockerfile, so only an explicit preview build is hidden.
 */
export function isIndexable(deploymentEnv = process.env.NEXT_PUBLIC_DEPLOYMENT_ENV) {
  return deploymentEnv !== "preview";
}

/** Site-wide robots metadata. Undefined keeps the default (index, follow). */
export function siteRobots(deploymentEnv?: string): Metadata["robots"] {
  return isIndexable(deploymentEnv) ? undefined : PREVIEW_ROBOTS;
}

export function absoluteUrl(path: string) {
  return new URL(path, SITE_URL).href;
}

type PageSeo = {
  /** Gets the " | Oren" suffix from the root layout; use { absolute } to opt out. */
  title: string | { absolute: string };
  description: string;
  /** Canonical path. Leave it out when the real URL is unknown. */
  path?: string;
  /** "segment" when the route has its own opengraph-image file. */
  image?: SocialImage | "segment";
  /** Social card copy, when it should differ from the page title or description. */
  socialTitle?: string;
  socialDescription?: string;
  article?: { publishedTime: string };
  robots?: Metadata["robots"];
};

/**
 * Metadata for a page that should appear in search results. When social copy is
 * set, Open Graph and Twitter use it. Otherwise Next fills those cards from the
 * page title (including the layout suffix) and description.
 */
export function pageMetadata({
  title,
  description,
  path,
  image = DEFAULT_OG_IMAGE,
  socialTitle,
  socialDescription,
  article,
  robots = INDEX,
}: PageSeo): Metadata {
  const shared = {
    siteName: SITE_NAME,
    locale: "en_US",
    ...(path ? { url: path } : {}),
    ...(socialTitle ? { title: socialTitle } : {}),
    ...(socialDescription ? { description: socialDescription } : {}),
    ...(image === "segment" ? {} : { images: [image] }),
  };
  const openGraph: Metadata["openGraph"] = article
    ? { ...shared, type: "article", publishedTime: article.publishedTime }
    : { ...shared, type: "website" };
  return {
    title,
    description,
    ...(path ? { alternates: { canonical: path } } : {}),
    openGraph,
    twitter: {
      card: "summary_large_image",
      site: X_HANDLE,
      ...(socialTitle ? { title: socialTitle } : {}),
      ...(socialDescription ? { description: socialDescription } : {}),
    },
    robots: isIndexable() ? robots : PREVIEW_ROBOTS,
  };
}

export type SeoStock = { id: string; ticker: string; name: string; category?: string };

/** Title, description and canonical path for a stock page. */
export function stockSeo(stock: SeoStock) {
  return {
    title: stockTitle(stock),
    description: stockDescription(stock),
    path: `/app/stocks/${encodeURIComponent(stock.id)}`,
  };
}

export const NVIDIA_GUIDE_PATH = "/blog/trade-tokenized-stocks-on-solana";

const BLOG_POST_PATHS = [
  "/blog/buy-tokenized-nvidia-tesla-stock-solana",
  "/blog/pre-ipo-tokenized-stocks-solana",
  "/blog/ai-trading-agent-tokenized-stocks-solana",
  "/blog/claude-stock-research-oren",
  "/blog/how-to-buy-tokenized-stocks",
  "/blog/what-is-an-ai-trading-agent",
  "/blog/what-are-tokenized-stocks",
  "/blog/buy-sp500-on-weekend",
  "/blog/tokenized-stock-split",
  "/blog/sell-if-nvidia-crashes",
  "/blog/nvidia-390-billion-supply-commitments",
  "/blog/send-tokenized-stock-solana",
  "/blog/jupiter-vs-titan-stock-swap",
  "/blog/tokenized-stocks-on-solana-list",
  "/blog/xstocks-vs-ondo-vs-backpack",
  "/blog/how-to-use-ai-for-stock-research",
];

/** Oren Wrapped's landing pages: the main one, and one for each search people make. */
export const WRAPPED_PATHS = ["/wrapped", "/wrapped/crypto", "/wrapped/stocks"];

/** Catalog stock with the market numbers that decide whether it belongs in search. */
export type CatalogStock = SeoStock & {
  liquidityUsd?: number;
  priceUsd?: number;
  volumeUsd?: number;
  sectorId?: string;
  logo?: string;
};

/**
 * A pool this deep is a market on its own. Thinner pools used to be noindex too,
 * which also hid quoted pages Google was already showing. A positive price is
 * enough: the page can show the quote. No price and no deep pool stays out.
 */
export const MIN_INDEXED_LIQUIDITY_USD = 10_000;

/** Quoted, or deep enough to stand as a market. pre-* listings are filtered separately. */
export function stockHasMarket(stock: CatalogStock) {
  return (stock.liquidityUsd ?? 0) >= MIN_INDEXED_LIQUIDITY_USD || (stock.priceUsd ?? 0) > 0;
}

/** Ids the catalog generates for newer listings, like stock-f4ucqqnk. */
const isGeneratedId = (id: string) => /^stock-[a-z0-9]+$/i.test(id);
const tickerKey = (stock: SeoStock) => stock.ticker.trim().toUpperCase();

/** Within one ticker, the deeper market wins, then a readable id. */
function outranks(a: CatalogStock, b: CatalogStock) {
  const liquidity = (a.liquidityUsd ?? 0) - (b.liquidityUsd ?? 0);
  if (liquidity !== 0) return liquidity > 0;
  return isGeneratedId(b.id) && !isGeneratedId(a.id);
}

/** The catalog entry search engines should see for each ticker, keyed by ticker. */
function primaryByTicker(catalog: CatalogStock[]) {
  const primary = new Map<string, CatalogStock>();
  for (const stock of catalog) {
    const current = primary.get(tickerKey(stock));
    if (!current || outranks(stock, current)) primary.set(tickerKey(stock), stock);
  }
  return primary;
}

/** One stock per ticker with a real market, deepest first. These are sitemap candidates. */
export function indexedStocks(catalog: CatalogStock[]): CatalogStock[] {
  return [...primaryByTicker(catalog).values()]
    .filter((stock) => !isNonEquityListing(stock))
    .filter((stock) => stockHasMarket(stock))
    .sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0));
}

function indexableIdentity(stock: CatalogStock, catalog: CatalogStock[]) {
  const slug = publicStockSlug(stock, catalog);
  const named = !isRawCode(slug) && !isRawCode(stockDisplayName(stock.name));
  return { slug, named };
}

/**
 * Canonical id and robots for one stock page. Another listing of the same ticker points
 * at the primary one; a primary without a real market is kept out of results.
 * An empty catalog (API unreachable) leaves a named page indexable under its own slug.
 * A raw code with no company name stays out of the index.
 */
export function stockIndexing(page: CatalogStock, catalog: CatalogStock[]): { canonicalId: string; robots: Metadata["robots"] } {
  // The detail endpoint can name a different ticker than the catalog list (CORZON vs CORZ),
  // so the catalog's own entry decides when it has one.
  const stock = catalog.find((entry) => entry.id === page.id) ?? page;
  if (isNonEquityListing(stock) || isNonEquityListing(page)) return { canonicalId: stock.id, robots: PRIVATE_ROBOTS };
  const identity = indexableIdentity(stock, catalog);
  const primary = primaryByTicker(catalog).get(tickerKey(stock));
  if (!primary) return { canonicalId: identity.slug, robots: identity.named ? INDEX : PRIVATE_ROBOTS };
  if (primary.id !== stock.id) {
    const target = indexableIdentity(primary, catalog);
    // A duplicate keeps the canonical of the deeper listing. A raw target is not a page to index.
    return { canonicalId: target.slug, robots: target.named ? INDEX : PRIVATE_ROBOTS };
  }
  return { canonicalId: identity.slug, robots: identity.named && stockHasMarket(stock) ? INDEX : PRIVATE_ROBOTS };
}

function blocksIndex(robots: Metadata["robots"]) {
  return Boolean(robots && typeof robots === "object" && !Array.isArray(robots) && robots.index === false);
}

export type ListedStock = { slug: string; stock: CatalogStock };

/**
 * Stocks whose pages name themselves as the canonical URL.
 * `resolve` is the identity the stock page reads from the detail endpoint.
 * When that id differs from the catalog row (a mint address that resolves to
 * cloudflare), the catalog id is dropped and the page's canonical slug is kept
 * if that page also names itself. Raw codes that never gain a company name are left out.
 */
export function listedStocks(catalog: CatalogStock[], resolve: (stock: CatalogStock) => CatalogStock | undefined): ListedStock[] {
  const seen = new Set<string>();
  const listed: ListedStock[] = [];
  for (const stock of indexedStocks(catalog)) {
    const page = resolve(stock) ?? stock;
    const identity = catalog.find((entry) => entry.id === page.id) ?? page;
    const decision = stockIndexing(page, catalog);
    const slug = decision.canonicalId;
    const owns = slug === identity.id || slug === publicStockSlug(identity, catalog);
    if (!owns || seen.has(slug) || isRawCode(slug) || blocksIndex(decision.robots)) continue;
    seen.add(slug);
    listed.push({ slug, stock: page });
  }
  return listed;
}

export function canonicalStockIds(catalog: CatalogStock[], resolve: (stock: CatalogStock) => CatalogStock | undefined): string[] {
  return listedStocks(catalog, resolve).map((entry) => entry.slug);
}

export { relatedStocks } from "./seo-related";

export type StockFacts = {
  id?: string;
  name: string;
  ticker: string;
  category?: string;
  priceUsd?: number;
  change24hPct?: number;
  retrievedAt?: string;
  /** Server platform fee in basis points. Omitted or 0 when the fee is off. */
  platformFeeBps?: number;
  /** Issuer names of the tokenized versions, deduplicated by the caller. */
  issuers: string[];
  tokenSymbols?: string[];
  logoUrl?: string;
  analysis?: SeoStockAnalysis;
};

/** The issuer behind a tokenized version, from the catalog field or the token's name. */
export function variantIssuer(variant: { name?: string; symbol?: string; issuer?: string }): string | undefined {
  const issuer = variant.issuer?.trim();
  if (issuer && issuer !== variant.symbol) return issuer;
  const name = variant.name ?? "";
  const suffix = / - ([^-]+)$/.exec(name)?.[1]?.trim();
  if (suffix) return suffix;
  if (/\bxStock\b/i.test(name)) return "xStocks";
  if (/\(Ondo Tokenized\)/i.test(name)) return "Ondo";
  return undefined;
}

const usd = (value: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value >= 1 ? 2 : 6 }).format(value);

/**
 * Questions answered on every stock page, built only from catalog facts. The same list
 * renders on the page and in its FAQPage structured data.
 */
export function stockFaq(stock: StockFacts): { question: string; answer: string }[] {
  const name = stockDisplayName(stock.name);
  const label = stockLabel(stock.name, stock.ticker);
  const pre = Boolean(stock.id && isPreListing(stock.id, stock.logoUrl));
  const shares = stock.category === "etf" || /\bETF\b/i.test(stock.name) ? "ETF shares" : stock.category === "index" ? "index" : "shares";
  const issuers = stock.issuers.length ? ` Oren lists ${stock.issuers.length === 1 ? "a version" : "versions"} from ${joinList(stock.issuers)}.` : "";
  const faq = pre
    ? [
        {
          question: `What is ${name} on Solana?`,
          answer: `${label} is listed on Oren as a Solana token. Review the token details and the trade in your wallet before you sign.`,
        },
        {
          question: `How do I buy ${stock.ticker} on Solana?`,
          answer: `Sign in to Oren with a Solana wallet, open ${name} and choose an amount in USDC. Review the route and fees, then sign the swap in your wallet.`,
        },
        usdcOrSolFaq(name, stock.platformFeeBps),
      ]
    : [
        {
          question: `What is tokenized ${name}?`,
          answer: `Tokenized ${name} is a token on Solana designed to track the price of ${label} ${shares}.${issuers} Each issuer sets its own terms for backing and redemption, so check them before you buy.`,
        },
        {
          question: `How do I buy ${stock.ticker} on Solana?`,
          answer: `Sign in to Oren with a Solana wallet, open ${name} and choose an amount in USDC. Review the route and fees, then sign the swap in your wallet.`,
        },
        usdcOrSolFaq(name, stock.platformFeeBps),
      ];
  const at = stock.retrievedAt ? new Date(stock.retrievedAt) : undefined;
  if (typeof stock.priceUsd === "number" && stock.priceUsd > 0 && at && Number.isFinite(at.getTime())) {
    const day = at.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    const change = typeof stock.change24hPct === "number" && Number.isFinite(stock.change24hPct)
      ? `, ${stock.change24hPct >= 0 ? "up" : "down"} ${Math.abs(stock.change24hPct).toFixed(2)}% over 24 hours`
      : "";
    const priced = pre
      ? `On ${day}, ${label} was priced at ${usd(stock.priceUsd)}${change}.`
      : `On ${day}, tokenized ${name} traded at ${usd(stock.priceUsd)}${change}.`;
    faq.push({
      question: `What is the ${stock.ticker} price on Solana?`,
      answer: `${priced} Prices on this page refresh regularly and can differ from the price you get at signing.`,
    });
  }
  if (stock.tokenSymbols?.length) {
    const issuerList = stock.issuers.length ? ` The listings identify ${joinList(stock.issuers)} as ${stock.issuers.length === 1 ? "an issuer" : "issuers"}.` : "";
    faq.push({
      question: `Which token symbols does Oren list for ${name} on Solana?`,
      answer: `Oren lists ${joinList(stock.tokenSymbols)} for ${label}.${issuerList} Check the mint address to identify a specific version.`,
    });
  }
  const research = stock.analysis && stockResearchAnswer(stock.ticker, stock.analysis);
  if (research) faq.push({ question: `What does Oren's research show about ${stock.ticker}?`, answer: research });
  return faq;
}

/** Breadcrumbs and the visible questions for one stock page. */
export function stockJsonLd({ path, name, faq }: { path: string; name: string; faq: { question: string; answer: string }[] }) {
  const crumbs = [{ name: SITE_NAME, path: "/" }, { name: "Markets", path: "/app/markets" }, { name, path }];
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: absoluteUrl(crumb.path) })),
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
      },
    ],
  };
}

const STATIC_ROUTES =["/", "/agents", "/autonomous", "/bench", "/token", "/roadmap", "/brand", "/changelog", "/blog", NVIDIA_GUIDE_PATH, ...BLOG_POST_PATHS, "/app/markets", "/app/calendar", ...WRAPPED_PATHS];

export function sitemapEntries({
  changelog,
  stockIds,
}: {
  changelog: { slug: string; date: string }[];
  stockIds: string[];
}): MetadataRoute.Sitemap {
  const latestRelease = changelog.reduce<string | undefined>((latest, entry) => (!latest || entry.date > latest ? entry.date : latest), undefined);
  return [
    ...STATIC_ROUTES.map((path) => ({
      url: absoluteUrl(path),
      ...(path === "/changelog" && latestRelease ? { lastModified: latestRelease } : {}),
    })),
    ...changelog.map((entry) => ({ url: absoluteUrl(`/changelog/${entry.slug}`), lastModified: entry.date })),
    ...[...new Set(stockIds)].map((id) => ({ url: absoluteUrl(`/app/stocks/${encodeURIComponent(id)}`) })),
  ];
}

export function robotsRules(deploymentEnv?: string): MetadataRoute.Robots {
  if (!isIndexable(deploymentEnv)) return { rules: { userAgent: "*", disallow: "/" } };
  return {
    rules: { userAgent: "*", allow: "/", disallow: "/api/" },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const WEBSITE_ID = `${SITE_URL}/#website`;

const ALTERNATE_SITE_NAME = "Oren Finance";

const publisher = {
  "@type": "Organization",
  "@id": ORGANIZATION_ID,
  name: SITE_NAME,
  alternateName: ALTERNATE_SITE_NAME,
  url: absoluteUrl("/"),
  logo: { "@type": "ImageObject", url: absoluteUrl(LOGO.url), width: LOGO.width, height: LOGO.height },
};

/**
 * A Wrapped landing page as a free web app, with its place in the site and the questions
 * answered on it. Only for questions and answers visible on the same page.
 */
export function wrappedJsonLd({ path, name, description, image, faq }: { path: string; name: string; description: string; image: string; faq: { question: string; answer: string }[] }) {
  const url = absoluteUrl(path);
  const crumbs = [{ name: SITE_NAME, path: "/" }, { name: "Wrapped", path: "/wrapped" }, ...(path === "/wrapped" ? [] : [{ name, path }])];
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${url}#app`,
        url,
        name,
        description,
        image: absoluteUrl(image),
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web",
        browserRequirements: "Requires a Solana wallet",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        inLanguage: "en",
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: absoluteUrl(crumb.path) })),
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
      },
    ],
  };
}

/** Organization and WebSite for the home page. */
export function siteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      { ...publisher, sameAs: SOCIAL_PROFILES },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: absoluteUrl("/"),
        name: SITE_NAME,
        alternateName: ALTERNATE_SITE_NAME,
        description: DEFAULT_DESCRIPTION,
        inLanguage: "en",
        publisher: { "@id": ORGANIZATION_ID },
      },
    ],
  };
}

/** Visible trail, in order: Home, section, page. */
export function breadcrumbJsonLd(crumbs: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: absoluteUrl(crumb.path),
    })),
  };
}

/** Only for questions and answers that are visible on the same page. */
export function faqJsonLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export function changelogJsonLd(entry: { slug: string; title: string; summary: string; date: string; image?: string }) {
  return blogPostingJsonLd(`/changelog/${entry.slug}`, entry);
}

export function blogPostingJsonLd(path: string, entry: { title: string; summary: string; date: string; image?: string }) {
  const url = absoluteUrl(path);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    url,
    mainEntityOfPage: url,
    headline: entry.title,
    description: entry.summary,
    datePublished: `${entry.date}T12:00:00Z`,
    image: [absoluteUrl(entry.image ?? DEFAULT_OG_IMAGE.url)],
    inLanguage: "en",
    author: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") },
    publisher,
  };
}

/** JSON.stringify does not escape "<", so a value containing "</script>" could end the tag. */
export function serializeJsonLd(data: unknown) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
