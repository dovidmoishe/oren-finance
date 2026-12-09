import { stockDisplayName, stockLabel } from "./seo-stock";

const TOKEN_SYMBOL = /^[A-Za-z][A-Za-z0-9.]{0,20}$/;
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

/** Token symbols from the catalog, then the plain ticker. Mint fragments are left out. */
export function listedTokenSymbols(stock: {
  ticker: string;
  symbols?: string[];
  variants?: { symbol?: string }[];
}) {
  return unique(
    [
      ...(stock.symbols ?? []).map(cleanSymbol),
      ...(stock.variants ?? []).map((variant) => cleanSymbol(variant.symbol)),
      cleanSymbol(stock.ticker),
    ],
    (symbol) => symbol.toUpperCase(),
  );
}

/** Visible line under the title. Omitted when the only symbol is the ticker already shown. */
export function tokenSymbolLine(stock: { ticker: string; symbols?: string[]; variants?: { symbol?: string }[] }) {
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

/**
 * The first catalog sentence. A period inside "Corp." or "U.S." is not the end.
 * Nothing is returned when the text has no sentence end within 280 characters.
 */
export function descriptionSentence(description?: string) {
  if (!description) return undefined;
  const text = description.replace(/\s+/g, " ").trim();
  if (!text || text.includes("<") || /\btokens\.xyz\b/i.test(text) || /\blive\b/i.test(text)) return undefined;
  const sentence = text.match(/^[\s\S]{1,280}?[.!?](?=\s+[A-Z]|$)/)?.[0];
  return sentence;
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

/**
 * Buys spend USDC. SOL pays the network fee on the signed transaction.
 * The platform fee is 50 bps (0.5%), charged in USDC. See api platform fee config.
 */
export function usdcOrSolFaq(name: string) {
  return {
    question: `Can I buy ${name} with USDC or SOL on Oren?`,
    answer: `You pay for ${name} in USDC. Oren charges a 0.5% platform fee in USDC on the swap. Signing also costs a Solana network fee in SOL, so the wallet needs some SOL. Review the route, the fee and the network fee in your wallet before you sign.`,
  };
}
