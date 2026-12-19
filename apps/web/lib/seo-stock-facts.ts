import { isRawCode, readableSlug } from "./seo-slug";
import { isPreListing, stockDisplayName, stockKind } from "./seo-stock";

const MINT_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ISSUER_LABEL = /^(?:ondo|xstocks?|prestocks|backpack securities)$/i;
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

export function cleanSymbol(value: string | undefined) {
  const symbol = value?.trim();
  return symbol && !ISSUER_LABEL.test(symbol) && TOKEN_SYMBOL.test(symbol) ? symbol : undefined;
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
export function seoStockText(value: string) {
  const text = value.replace(/\s+/g, " ").replace(/\s*\u2014\s*/g, ". ").trim();
  return text && !/<|\btokens\.xyz\b|\blive\b|\breal[\s\u2010-\u2015-]?time\b/i.test(text) ? text : undefined;
}

export function descriptionSentence(description?: string) {
  const text = description && seoStockText(description);
  if (!text) return undefined;
  for (let index = 0; index < text.length && index < 280; index += 1) {
    if (!sentenceEnd(text, index)) continue;
    const sentence = text.slice(0, index + 1);
    return /\bxStock(?:\s+\([^)]*\))?\s+is a tracker certificate\b/i.test(sentence) ? undefined : sentence;
  }
  return undefined;
}

/** Names the catalog lists that are not already the title, the ticker, or a token symbol. */
export function alternateNames(stock: { id: string; name: string; ticker: string; aliases?: string[] }, symbols: string[], legalName: string) {
  const { id, name, ticker, aliases = [] } = stock;
  const skip = new Set(
    [id, readableSlug(name) ?? "", name, stockDisplayName(name), ticker, legalName, ...symbols].map((item) => item.trim().toLowerCase()),
  );
  return unique(
    aliases.map((alias) => alias.trim()).filter((alias) => alias
      && !isRawCode(alias)
      && !/^pre-/i.test(alias)
      && !/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(alias)
      && !MINT_ADDRESS.test(alias)
      && !ISSUER_LABEL.test(alias)
      && !/\sPreStocks$/i.test(alias)
      && !skip.has(alias.toLowerCase())
      && seoStockText(alias)),
    (alias) => alias.toLowerCase(),
  );
}

export function stockAtAGlance(input: {
  id: string;
  name: string;
  category?: string;
  sector?: string;
  sectorId?: string;
  logoUrl?: string;
  variantCount: number;
  issuers: string[];
  tokenSymbols: string[];
}) {
  const sector = input.sector ?? input.sectorId?.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const facts = [
    { label: "Asset type", value: isPreListing(input.id, input.logoUrl) ? "Pre-listing" : stockKind(input) },
    { label: "Sector", value: sector && seoStockText(sector) },
    { label: "Token symbols", value: joinList(input.tokenSymbols) },
    { label: input.issuers.length === 1 ? "Issuer" : "Issuers", value: joinList(input.issuers) },
    { label: "Tokenized versions", value: input.variantCount > 0 ? String(input.variantCount) : undefined },
  ];
  return facts.filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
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
