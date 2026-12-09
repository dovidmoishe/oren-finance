import { stockDisplayName } from "./seo-stock";

// Public stock URLs. The catalog id is the API key. Search uses a readable slug when
// the id is a generated code and the company name is a real name.

export type SlugStock = { id: string; name: string; ticker: string; liquidityUsd?: number };

/** Catalog ids that are codes, not names: pre-prestj4y, stock-cfdp5ssu, solana-<mint>. */
export function isRawCode(value: string) {
  const text = value.trim();
  return /^pre-[a-z0-9]+$/i.test(text) || /^stock-[a-z0-9]+$/i.test(text) || /^solana-/i.test(text);
}

/**
 * The catalog files Kalshi and Polymarket next to pre-IPO companies. They are venues,
 * not shares, so a readable slug would still be the wrong kind of page.
 */
const NON_EQUITY_NAMES = new Set(["KALSHI", "POLYMARKET"]);

export function isNonEquityListing(stock: { ticker: string; name: string }) {
  const ticker = stock.ticker.trim().toUpperCase();
  const name = stockDisplayName(stock.name).trim().toUpperCase();
  return NON_EQUITY_NAMES.has(ticker) || NON_EQUITY_NAMES.has(name);
}

/** Known catalog typos. The key is the id the API stores. The value is the public slug. */
export const STOCK_SLUG_ALIASES: Record<string, string> = {
  "cheescake-factory": "cheesecake-factory",
};

/** A URL slug from a company name. Undefined when the name is itself a code. */
export function readableSlug(name: string): string | undefined {
  const display = stockDisplayName(name);
  if (!display || isRawCode(display)) return undefined;
  const slug = display
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length < 2 || isRawCode(slug)) return undefined;
  return slug;
}

/** The slug that should be canonical for this catalog row. */
export function publicStockSlug(stock: SlugStock, catalog: readonly SlugStock[] = []): string {
  if (isNonEquityListing(stock)) return stock.id;
  const alias = STOCK_SLUG_ALIASES[stock.id];
  if (alias) return alias;
  if (!isRawCode(stock.id)) return stock.id;
  const readable = readableSlug(stock.name);
  if (!readable) return stock.id;
  // A readable catalog id already owns this slug. A second listing keeps a distinct url;
  // stockIndexing still points both at whichever row is the primary.
  if (!catalog.some((other) => other.id === readable && other.id !== stock.id)) return readable;
  const withTicker = `${readable}-${stock.ticker.trim().toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
  if (withTicker !== readable && !catalog.some((other) => other.id === withTicker)) return withTicker;
  return stock.id;
}

/** Catalog id to fetch for a URL slug. Unknown slugs pass through for the API to resolve. */
export function catalogIdForSlug(slug: string, catalog: readonly SlugStock[]): string {
  if (catalog.some((stock) => stock.id === slug)) return slug;
  const match = catalog.find((stock) => publicStockSlug(stock, catalog) === slug);
  if (match) return match.id;
  const alias = Object.entries(STOCK_SLUG_ALIASES).find(([, publicSlug]) => publicSlug === slug);
  return alias?.[0] ?? slug;
}

/**
 * Permanent redirect target when the requested slug is a raw code or a known typo.
 * Ticker aliases such as /app/stocks/TSLA stay put and rely on the canonical tag.
 */
export function redirectStockSlug(requested: string, canonicalId: string): string | undefined {
  if (!requested || requested === canonicalId) return undefined;
  if (isRawCode(requested) || Object.prototype.hasOwnProperty.call(STOCK_SLUG_ALIASES, requested)) return canonicalId;
  return undefined;
}
