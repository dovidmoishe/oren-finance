import type { TokensAssetRaw, TokensVariantRaw } from './tokens.types';

const TOKEN_SYMBOL = /^[A-Za-z][A-Za-z0-9.]{0,20}$/;

function cleanSymbol(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const symbol = value.trim();
  return TOKEN_SYMBOL.test(symbol) ? symbol : undefined;
}

function uniqueText(
  values: Array<string | undefined>,
  key: (value: string) => string,
): string[] {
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

/** Catalog copy only. Drop markup, the data provider's name, and a "live" claim. */
function catalogText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.includes('<')) return undefined;
  if (/\btokens\.xyz\b/i.test(text) || /\blive\b/i.test(text)) return undefined;
  return text;
}

function explicitSymbols(
  rows: Array<TokensVariantRaw | undefined>,
): Array<string | undefined> {
  return rows.map((row) => cleanSymbol(row?.symbol));
}

/** Token symbols from the asset, its equity variants, and the plain ticker. */
export function catalogSymbols(
  raw: TokensAssetRaw,
  ticker: string,
): string[] | undefined {
  const groups = raw.variantGroups;
  const listed = Array.isArray(raw.symbols) ? raw.symbols.map(cleanSymbol) : [];
  const symbols = uniqueText(
    [
      ...explicitSymbols([
        ...(groups?.tokenizedEquity ?? []),
        ...(groups?.etf ?? []),
        ...(raw.variants ?? []),
        raw.primaryVariant,
      ]),
      ...listed,
      cleanSymbol(raw.symbol),
      cleanSymbol(ticker),
    ],
    (symbol) => symbol.toUpperCase(),
  );
  return symbols.length ? symbols : undefined;
}

export function catalogAliases(raw: TokensAssetRaw): string[] | undefined {
  if (!Array.isArray(raw.aliases)) return undefined;
  const aliases = uniqueText(
    raw.aliases.map((alias) => catalogText(alias)),
    (alias) => alias.toLowerCase(),
  ).filter((alias) => alias.length <= 120);
  return aliases.length ? aliases : undefined;
}

export function catalogDescription(
  rawInput: TokensAssetRaw,
  raw: TokensAssetRaw,
): string | undefined {
  const profile = rawInput.includes?.profile;
  const profileText =
    profile?.ok === true ? profile.data?.description : undefined;
  return catalogText(raw.description) ?? catalogText(profileText);
}
