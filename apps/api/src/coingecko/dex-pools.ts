import { z } from 'zod';

/**
 * DEX pools for a Solana token from CoinGecko's onchain data (GeckoTerminal),
 * parsed and summed without I/O. GeckoTerminal counts a "buy" as a swap into a
 * pool's base token, so a pool that quotes our token flips buys and sells.
 */

const usd = z
  .union([z.string().regex(/^\d+(\.\d+)?(e[+-]?\d+)?$/i), z.number()])
  .transform(Number)
  .pipe(z.number().finite().min(0));
const optionalUsd = usd.nullish().catch(undefined);
const txWindow = z
  .object({
    buys: z.number().int().min(0),
    sells: z.number().int().min(0),
  })
  .nullish()
  .catch(undefined);
const relation = z
  .object({ data: z.object({ id: z.string() }).nullish() })
  .nullish()
  .catch(undefined);
const pool = z.object({
  attributes: z.object({
    address: z.string().min(1).max(64),
    name: z.string().max(160).nullish().catch(undefined),
    reserve_in_usd: optionalUsd,
    volume_usd: z
      .object({ h1: optionalUsd, h24: optionalUsd })
      .nullish()
      .catch(undefined),
    transactions: z
      .object({ h1: txWindow, h24: txWindow })
      .nullish()
      .catch(undefined),
  }),
  relationships: z
    .object({ base_token: relation, quote_token: relation, dex: relation })
    .nullish()
    .catch(undefined),
});
const body = z.object({ data: z.array(pool.nullable().catch(null)) });

export interface TradeCounts {
  buys: number;
  sells: number;
}

export interface DexPool {
  address: string;
  name?: string;
  dex?: string;
  /** Whether our token is the pool's base or quote token. */
  side: 'base' | 'quote';
  liquidityUsd?: number;
  volume1hUsd?: number;
  volume24hUsd?: number;
  /** Swaps buying or selling our token, already flipped for quote-side pools. */
  trades1h?: TradeCounts;
  trades24h?: TradeCounts;
}

function trades(
  window: { buys: number; sells: number } | null | undefined,
  side: 'base' | 'quote',
): TradeCounts | undefined {
  if (!window) return undefined;
  return side === 'base'
    ? { buys: window.buys, sells: window.sells }
    : { buys: window.sells, sells: window.buys };
}

/**
 * The pools that trade `mint`, or null when the body is not a pool list.
 * A pool that names neither side as `mint` is dropped: its counts would
 * describe another token.
 */
export function parseTokenPools(raw: unknown, mint: string): DexPool[] | null {
  const parsed = body.safeParse(raw);
  if (!parsed.success) return null;
  const id = `solana_${mint}`;
  const pools: DexPool[] = [];
  for (const row of parsed.data.data) {
    if (!row) continue;
    const r = row.relationships;
    const side =
      r?.base_token?.data?.id === id
        ? 'base'
        : r?.quote_token?.data?.id === id
          ? 'quote'
          : null;
    if (!side) continue;
    const a = row.attributes;
    pools.push({
      address: a.address,
      name: a.name ?? undefined,
      dex: r?.dex?.data?.id ?? undefined,
      side,
      liquidityUsd: a.reserve_in_usd ?? undefined,
      volume1hUsd: a.volume_usd?.h1 ?? undefined,
      volume24hUsd: a.volume_usd?.h24 ?? undefined,
      trades1h: trades(a.transactions?.h1, side),
      trades24h: trades(a.transactions?.h24, side),
    });
  }
  return pools;
}

export interface DexActivity {
  poolCount: number;
  /** Sums over pools that report the field; undefined when none do. */
  liquidityUsd?: number;
  volume24hUsd?: number;
  trades1h?: TradeCounts;
  trades24h?: TradeCounts;
  /** Buys over all swaps in the last 24 hours, 0–1. */
  buyShare24h?: number;
  /** The deepest pools first, at most three. */
  topPools: DexPool[];
}

function sum(values: (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : undefined;
}

function sumTrades(values: (TradeCounts | undefined)[]) {
  const known = values.filter((v): v is TradeCounts => v !== undefined);
  if (!known.length) return undefined;
  return known.reduce(
    (a, b) => ({ buys: a.buys + b.buys, sells: a.sells + b.sells }),
    { buys: 0, sells: 0 },
  );
}

/** Liquidity, volume and swap counts across the token's pools. */
export function summarizeDexActivity(pools: DexPool[]): DexActivity {
  const trades24h = sumTrades(pools.map((p) => p.trades24h));
  const swaps = trades24h ? trades24h.buys + trades24h.sells : 0;
  return {
    poolCount: pools.length,
    liquidityUsd: sum(pools.map((p) => p.liquidityUsd)),
    volume24hUsd: sum(pools.map((p) => p.volume24hUsd)),
    trades1h: sumTrades(pools.map((p) => p.trades1h)),
    trades24h,
    buyShare24h: trades24h && swaps > 0 ? trades24h.buys / swaps : undefined,
    topPools: [...pools]
      .sort((a, b) => (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1))
      .slice(0, 3),
  };
}
