// Stock titles and descriptions. Pure, so the page, the FAQ and tests share one wording.
// The root layout appends " | Oren". Keep the rendered title within 65 characters and the description within 160.

export const STOCK_TITLE_SUFFIX = " | Oren";
export const STOCK_TITLE_LIMIT = 65;
export const STOCK_DESCRIPTION_LIMIT = 160;

const TITLE_BODY_LIMIT = STOCK_TITLE_LIMIT - STOCK_TITLE_SUFFIX.length;

/** Pre-listings (pre-*) are not labeled as stocks. Kalshi and Polymarket are not equities. */
export function isPreListing(id: string, logoUrl?: string) {
  return id.startsWith("pre-") || Boolean(logoUrl?.includes("/logos/prestocks/"));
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

function firstThatFits(candidates: string[], limit = TITLE_BODY_LIMIT) {
  const fit = candidates.find((candidate) => candidate.length <= limit);
  if (fit) return fit;
  const last = candidates.at(-1) ?? "";
  return last.length <= limit ? last : last.slice(0, limit).trimEnd();
}

type StockCopyInput = { id: string; name: string; ticker: string; category?: string };

/**
 * "NVIDIA tokenized stock (NVDA)", or "Tokenized Roundhill Memory ETF (DRAM)" when the
 * name already says what it is. `name` may be swapped for the ticker in shorter forms.
 */
function tokenizedPhrase(display: string, ticker: string, kind: ReturnType<typeof stockKind>) {
  const named = new RegExp(`\\b${kind}\\b`, "i").test(display);
  const symbol = display.toUpperCase() === ticker.toUpperCase() ? "" : ` (${ticker})`;
  return named ? `Tokenized ${display}${symbol}` : `${display} tokenized ${kind}${symbol}`;
}

/** Title before the layout suffix. The rendered tag is this plus " | Oren". */
export function stockTitle(stock: StockCopyInput) {
  const label = stockLabel(stock.name, stock.ticker);
  const ticker = stock.ticker.trim();
  if (isPreListing(stock.id)) {
    return firstThatFits([`${label} on Solana: chart and AI research`, `${label} on Solana: AI research`, `${label} on Solana`, label, `${ticker} on Solana`]);
  }
  const kind = stockKind(stock);
  const full = tokenizedPhrase(stockDisplayName(stock.name), ticker, kind);
  const short = tokenizedPhrase(ticker, ticker, kind);
  return firstThatFits([
    `${full} on Solana: chart and AI research`,
    `${full} on Solana: AI research`,
    `${full} on Solana`,
    `${label} on Solana`,
    label,
    `${short} on Solana: AI research`,
    `${short} on Solana`,
    `${ticker} on Solana`,
  ]);
}

const AGENT_LINE = "Connect an agent that trades it within limits you set.";

/** Research first: the chart and AI research, then agent trading inside the user's limits. */
export function stockDescription(stock: StockCopyInput) {
  const label = stockLabel(stock.name, stock.ticker);
  const ticker = stock.ticker.trim();
  const body = "see the price chart and read AI research on Oren.";
  if (isPreListing(stock.id)) {
    return firstThatFits([`${label} on Solana: ${body} ${AGENT_LINE}`, `${ticker} on Solana: ${body} ${AGENT_LINE}`], STOCK_DESCRIPTION_LIMIT);
  }
  const kind = stockKind(stock);
  const full = tokenizedPhrase(stockDisplayName(stock.name), ticker, kind);
  const short = tokenizedPhrase(ticker, ticker, kind);
  return firstThatFits([
    `${full} on Solana: ${body} ${AGENT_LINE}`,
    `${short} on Solana: ${body} ${AGENT_LINE}`,
    `${short} on Solana: ${body}`,
  ], STOCK_DESCRIPTION_LIMIT);
}

export const STOCK_FALLBACK_DESCRIPTION =
  "A tokenized stock on Solana: see the price chart and read AI research on Oren. Connect an agent that trades it within limits you set.";
