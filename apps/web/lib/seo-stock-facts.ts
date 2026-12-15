import { stockDisplayName, stockLabel } from "./seo-stock";

const TOKEN_SYMBOL = /^[A-Za-z][A-Za-z0-9.]{0,20}$/;
/** The catalog logo for an xStock is named with that token's symbol. */
const XSTOCK_LOGO = /\/logos\/xstocks\/([A-Za-z][A-Za-z0-9.]{0,20})\.(?:png|webp|jpe?g)(?:$|[?#])/i;
const LEGAL_SUFFIX =
  /(?:\s)+(?:Inc\.?|Incorporated|Corp\.?|Corporation|PLC|P\.L\.C\.|Ltd\.?|Limited|L\.L\.C\.|LLC|L\.P\.|LP|N\.V\.|S\.A\.|AG|SE|Co\.|Company|Holdings|Group)\.?$/i;

export function joinList(items: string[]) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function cleanSymbol(value: string | undefined) {
  const symbol = value?.trim();
  return symbol && TOKEN_SYMBOL.test(symbol) ? symbol : undefined;
}

function unique(values: Array<string | undefined>, key: (value: string) => string) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (!value) continue;
    const id = key(value);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(value);
  }
  return out;
}

/** xStock symbol encoded in the catalog logo URL, such as .../logos/xstocks/NVDAx.png. */
export function xstockLogoSymbol(logoUrl?: string) {
  const symbol = logoUrl ? XSTOCK_LOGO.exec(logoUrl)?.[1] : undefined;
  return cleanSymbol(symbol);
}

/** Token symbols from the catalog, then the plain ticker. Mint fragments are left out. */
export function listedTokenSymbols(stock: {
  ticker: string;
  symbols?: string[];
  variants?: { symbol?: string }[];
  logoUrl?: string;
}) {
  const symbols = unique(
    [
      ...(stock.symbols ?? []).map(cleanSymbol),
      ...(stock.variants ?? []).map((variant) => cleanSymbol(variant.symbol)),
      xstockLogoSymbol(stock.logoUrl),
      cleanSymbol(stock.ticker),
    ],
    (symbol) => symbol.toUpperCase(),
  );
  const ticker = stock.ticker.trim().toUpperCase();
  return [...symbols.filter((symbol) => symbol.toUpperCase() !== ticker), ...symbols.filter((symbol) => symbol.toUpperCase() === ticker)];
}

/** Visible line under the title. Omitted when the only symbol is the ticker already shown. */
export function tokenSymbolLine(stock: { ticker: string; symbols?: string[]; variants?: { symbol?: string }[]; logoUrl?: string }) {
  const symbols = listedTokenSymbols(stock);
  const ticker = stock.ticker.trim().toUpperCase();
  if (!symbols.some((symbol) => symbol.toUpperCase() !== ticker)) return undefined;
  return `Token symbols: ${joinList(symbols)}`;
}

/** A longer catalog alias that adds a legal suffix to the display name. */
export function legalDisplayName(name: string, aliases: string[] = []) {
  const display = stockDisplayName(name);
  const folded = display.toLowerCase();
  const matches = aliases.filter((alias) => {
    const text = alias.trim();
    return text.toLowerCase().startsWith(folded) && text.length > display.length && LEGAL_SUFFIX.test(text);
  });
  matches.sort((a, b) => b.length - a.length);
  return matches[0]?.trim() || display;
}

const INITIALS = /(?:^|\s)(?:[A-Z]\.)*[A-Z]$/;

/** A period that ends a sentence, not an initial such as "U.S." or "Corp." before a lowercase word. */
function sentenceEnd(text: string, index: number) {
  const mark = text[index];
  if (mark !== "." && mark !== "!" && mark !== "?") return false;
  if (index >= 280) return false;
  if (mark === "." && INITIALS.test(text.slice(0, index))) return false;
  const rest = text.slice(index + 1);
  if (rest === "") return true;
  if (!/^\s+[A-Z]/.test(rest)) return false;
  return true;
}

/**
 * The first catalog sentence. Initials such as "U.S." are not the end.
 * Nothing is returned when the text has no sentence end within 280 characters.
 */
export function descriptionSentence(description?: string) {
  if (!description) return undefined;
  const text = description.replace(/\s+/g, " ").trim();
  if (!text || text.includes("<") || /\btokens\.xyz\b/i.test(text) || /\blive\b/i.test(text)) return undefined;
  for (let index = 0; index < text.length && index < 280; index += 1) {
    if (sentenceEnd(text, index)) return text.slice(0, index + 1);
  }
  return undefined;
}

/** Names the catalog lists that are not already the title, the ticker, or a token symbol. */
export function alternateNames(name: string, ticker: string, symbols: string[], aliases: string[], legalName: string) {
  const skip = new Set(
    [name, stockDisplayName(name), ticker, legalName, ...symbols].map((item) => item.trim().toLowerCase()),
  );
  return unique(
    aliases.map((alias) => alias.trim()).filter((alias) => alias && !skip.has(alias.toLowerCase())),
    (alias) => alias.toLowerCase(),
  );
}

export function stockAboutParagraphs(input: {
  name: string;
  ticker: string;
  symbols?: string[];
  aliases?: string[];
  description?: string;
  logoUrl?: string;
  variantCount: number;
  issuers: string[];
}) {
  const legal = legalDisplayName(input.name, input.aliases);
  const symbols = listedTokenSymbols(input);
  const symbolLine = tokenSymbolLine({ ...input, symbols });
  const aliases = alternateNames(input.name, input.ticker, symbols, input.aliases ?? [], legal);
  const versions = input.variantCount === 1 ? "a tokenized version" : `${input.variantCount} tokenized versions`;
  const from = input.issuers.length ? ` from ${joinList(input.issuers)}` : "";
  const symbolSentence = symbolLine ? ` ${symbolLine}.` : "";
  const also = aliases.length ? ` Also called ${joinList(aliases)}.` : "";
  const lead = `${stockLabel(legal, input.ticker)} trades on Solana as ${versions}${from}.${symbolSentence}${also} Oren shows its price, chart, liquidity and research, and compares swap routes from Jupiter and Titan for you to review and sign in your wallet.`;
  const about = descriptionSentence(input.description);
  return about ? [lead, about] : [lead];
}

/** Percent text for a server fee in basis points. Absent unless the fee is on. */
export function platformFeePercent(bps: number | undefined) {
  if (bps === undefined || !Number.isInteger(bps) || bps <= 0 || bps > 255) return undefined;
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "");
}

/**
 * Buys spend USDC. The platform fee percent is the server's configured bps.
 * In-app review uses Privy gas sponsorship: the embedded wallet is not the fee payer.
 */
export function usdcOrSolFaq(name: string, platformFeeBps?: number) {
  const percent = platformFeePercent(platformFeeBps);
  const fee = percent
    ? `Oren charges a ${percent}% platform fee in USDC on the swap and covers the Solana network fee when you review and sign the trade in Oren.`
    : `Oren covers the Solana network fee when you review and sign the trade in Oren. Check the route and the platform fee in your wallet before you sign.`;
  const close = percent ? " Check the route and fee in your wallet before you sign." : "";
  return {
    question: `Can I buy ${name} with USDC or SOL on Oren?`,
    answer: `You pay for ${name} in USDC. ${fee}${close}`,
  };
}
