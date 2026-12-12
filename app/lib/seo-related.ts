export type RelatedStock = {
  id: string;
  ticker: string;
  name: string;
  category?: string;
  liquidityUsd?: number;
  volumeUsd?: number;
  sectorId?: string;
  issuers?: string[];
};

const ISSUER_MARKS: { pattern: RegExp; issuer: string }[] = [
  { pattern: /\(Ondo Tokenized\)|\bOndo\b/i, issuer: "Ondo" },
  { pattern: /Backpack/i, issuer: "Backpack Securities" },
  { pattern: /\bxStocks?\b/i, issuer: "xStocks" },
];

function nameIssuers(name: string) {
  return ISSUER_MARKS.filter((mark) => mark.pattern.test(name)).map((mark) => mark.issuer);
}

function sharesIssuer(issuers: string[] | undefined, other: RelatedStock) {
  if (!issuers?.length) return false;
  const peer = new Set([...nameIssuers(other.name), ...(other.issuers ?? [])].map((issuer) => issuer.toLowerCase()));
  return issuers.some((issuer) => peer.has(issuer.toLowerCase()));
}

function byMarket(a: RelatedStock, b: RelatedStock) {
  const volume = (b.volumeUsd ?? 0) - (a.volumeUsd ?? 0);
  if (volume !== 0) return volume;
  const liquidity = (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
  if (liquidity !== 0) return liquidity;
  return a.id.localeCompare(b.id);
}

/**
 * About six related stock pages: same sector, issuer or fund type first,
 * then the highest volume. Equity is too broad to count as a shared type.
 */
export function relatedStocks(
  stock: { id: string; category?: string; sectorId?: string; issuers?: string[] },
  indexed: RelatedStock[],
  count = 6,
): RelatedStock[] {
  const pool = indexed.filter((other) => other.id !== stock.id && other.name !== other.id);
  const score = (other: RelatedStock) => {
    let rank = 0;
    if (stock.sectorId && other.sectorId === stock.sectorId) rank += 4;
    if (sharesIssuer(stock.issuers, other)) rank += 3;
    if (stock.category && stock.category !== "equity" && other.category === stock.category) rank += 2;
    return rank;
  };
  const preferred = pool.filter((other) => score(other) > 0).sort((a, b) => score(b) - score(a) || byMarket(a, b));
  const rest = pool.filter((other) => score(other) === 0).sort(byMarket);
  return [...preferred, ...rest].slice(0, count);
}
