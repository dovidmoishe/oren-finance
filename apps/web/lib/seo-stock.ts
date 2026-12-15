// Stock titles and descriptions. Pure, so the page, the FAQ and tests share one wording.
// The root layout appends " | Oren". Keep the rendered title near 60 characters.

export const STOCK_TITLE_SUFFIX = " | Oren";
export const STOCK_TITLE_LIMIT = 60;

const TITLE_BODY_LIMIT = STOCK_TITLE_LIMIT - STOCK_TITLE_SUFFIX.length;

/** Pre-listings (pre-*) are not labeled as stocks. Kalshi and Polymarket are not equities. */
export function isPreListing(id: string) {
  return id.startsWith("pre-");
}

/** Drop a trailing issuer parenthesis such as "(Ondo Tokenized)" or "(Backpack Securities)". */
export function stockDisplayName(name: string) {
  const trimmed = name.trim().replace(/\s+\([^)]*\)\s*$/, "").trim();
  return trimmed || name.trim();
}

/** "NVIDIA (NVDA)", or just the name when it already is the ticker. */
export function stockLabel(name: string, ticker: string) {
  const display = stockDisplayName(name);
  const symbol = ticker.trim();
  if (display.toUpperCase() === symbol.toUpperCase()) return display;
  return `${display} (${symbol})`;
}

export function stockKind(stock: { name: string; category?: string }): "stock" | "ETF" | "index" {
  if (stock.category === "etf" || /\bETF\b/i.test(stock.name)) return "ETF";
  if (stock.category === "index") return "index";
  return "stock";
}

function firstThatFits(candidates: string[]) {
  const fit = candidates.find((candidate) => candidate.length <= TITLE_BODY_LIMIT);
  if (fit) return fit;
  const last = candidates.at(-1) ?? "";
  return last.length <= TITLE_BODY_LIMIT ? last : last.slice(0, TITLE_BODY_LIMIT).trimEnd();
}

/** Title before the layout suffix. The rendered tag is this plus " | Oren". */
export function stockTitle(stock: { id: string; name: string; ticker: string; category?: string }) {
  const label = stockLabel(stock.name, stock.ticker);
  const ticker = stock.ticker.trim();
  if (isPreListing(stock.id)) return firstThatFits([`${label} on Solana`, label, `${ticker} on Solana`]);
  const kind = stockKind(stock);
  return firstThatFits([
    `${label} tokenized ${kind} on Solana`,
    `${label} on Solana`,
    label,
    `${ticker} tokenized ${kind} on Solana`,
    `${ticker} on Solana`,
  ]);
}

export function stockDescription(stock: { id: string; name: string; ticker: string; category?: string }) {
  const label = stockLabel(stock.name, stock.ticker);
  const lead = `${label} price, 24 hour change, liquidity and research on Oren.`;
  if (isPreListing(stock.id)) return `${lead} Review a trade in your Solana wallet.`;
  return `${lead} Review a trade for the tokenized ${stockKind(stock)} in your Solana wallet.`;
}

export const STOCK_FALLBACK_DESCRIPTION =
  "Price, 24 hour change, liquidity and research for a tokenized stock on Solana.";
