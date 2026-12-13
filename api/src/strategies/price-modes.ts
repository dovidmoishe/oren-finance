import type {
  AssetRef,
  PriceMode,
  RunPriceSource,
} from '../../types/strategies';
import { INDEX_REF } from './strategy-market';

/** A run's price mode, from its pinned refs: `coingecko_token` when any asset is pinned to a coin. */
export function priceModeOf(refs: Record<string, AssetRef> | null): PriceMode {
  return Object.values(refs ?? {}).some(
    (r) => r.price?.mode === 'coingecko_token',
  )
    ? 'coingecko_token'
    : 'stock';
}

/** Where each of a run's series comes from, as pinned when it started, index last. */
export function runPriceSources(
  assets: string[],
  refs: Record<string, AssetRef> | null,
): RunPriceSource[] {
  const rows = assets.map((asset): RunPriceSource => {
    const ref = refs?.[asset];
    if (ref?.price)
      return {
        asset,
        role: 'asset',
        source: 'coingecko_token',
        coingeckoId: ref.price.coingeckoId,
        mint: ref.price.mint,
        pinnedAt: ref.price.pinnedAt,
      };
    return {
      asset,
      role: 'asset',
      source: ref?.coingeckoId ? 'coingecko_etf' : 'stock_feed',
      coingeckoId: ref?.coingeckoId ?? null,
      mint: ref?.coingeckoId ? null : (ref?.mint ?? null),
      pinnedAt: null,
    };
  });
  return [
    ...rows,
    {
      asset: 'QQQ',
      role: 'index',
      source: 'coingecko_etf',
      coingeckoId: INDEX_REF.coingeckoId,
      mint: null,
      pinnedAt: null,
    },
  ];
}
