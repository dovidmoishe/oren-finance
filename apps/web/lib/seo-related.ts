import { isPreListing } from "./seo-stock";

export type RelatedStock = {
  id: string;
  ticker: string;
  name: string;
  category?: string;
  liquidityUsd?: number;
  volumeUsd?: number;
  sectorId?: string;
  issuers?: string[];
  logo?: string;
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

function stockOffset(id: string, size: number) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0) % size;
}

/**
 * Keep pre-listings together and prefer sector, issuer and fund type matches.
 * Rotate the volume-sorted pool by stock ID to spread the remaining links.
 */
export function relatedStocks(
  stock: Pick<RelatedStock, "id" | "category" | "sectorId" | "issuers" | "logo">,
  indexed: RelatedStock[],
  count = 6,
): RelatedStock[] {
  const pre = isPreListing(stock.id, stock.logo);
  const pool = indexed.filter((other) => other.name !== other.id && isPreListing(other.id, other.logo) === pre).sort(byMarket);
  if (pool.length === 0 || count <= 0) return [];
  const position = pool.findIndex((other) => other.id === stock.id);
  const neighbor = position >= 0 && count > 1 ? pool[(position + 1) % pool.length] : undefined;
  const offset = stockOffset(stock.id, pool.length);
  const peers = [...pool.slice(offset), ...pool.slice(0, offset)].filter((other) => other.id !== stock.id);

  const score = (other: RelatedStock) => {
    let rank = 0;
    if (stock.sectorId && other.sectorId === stock.sectorId) rank += 4;
    if (sharesIssuer(stock.issuers, other)) rank += 3;
    if (stock.category && stock.category !== "equity" && other.category === stock.category) rank += 2;
    return rank;
  };
  const ranked = peers.sort((a, b) => score(b) - score(a)).slice(0, count);
  // Keep one link to the next page in the same listing group for catalog coverage.
  if (!neighbor || neighbor.id === stock.id || ranked.includes(neighbor)) return ranked;
  return [...ranked.slice(0, -1), neighbor];
}
