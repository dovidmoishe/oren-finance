import { getStock, getStockCharts } from '@/services/market-service'
import { DEMO_MODE } from '@/services/config'
import { readJson, writeJson } from '@/services/storage'
import type { StockCharts } from '@/types'

export interface WidgetRow {
  assetId: string
  ticker: string
  name: string
  priceUsd?: number
  change24hPct?: number
  /** Today's closes, thinned out for a small sparkline. */
  closes: number[]
}

export interface WidgetSnapshot {
  rows: WidgetRow[]
  updatedAt: string
  demo: boolean
}

const ASSETS_KEY = 'widget:assets'
const SNAPSHOT_KEY = 'widget:snapshot'
// Catalog ids on the API, e.g. GET /stocks/nvidia.
const DEFAULT_ASSETS = ['nvidia', 'apple', 'tesla', 'sp500', 'invesco-qqq']
const MAX_ROWS = 5
const SPARK_POINTS = 24

/** The stocks the widget follows: your largest holdings first, topped up with a starter list. */
export function setWidgetAssets(assetIds: string[]) {
  writeJson(ASSETS_KEY, [...new Set([...assetIds, ...DEFAULT_ASSETS])].slice(0, MAX_ROWS))
}

export function cachedWidgetSnapshot() {
  return readJson<WidgetSnapshot>(SNAPSHOT_KEY)
}

/** Fetches fresh prices for the widget. Keeps the last good rows when a stock fails to load. */
export async function loadWidgetSnapshot(): Promise<WidgetSnapshot> {
  const ids = readJson<string[]>(ASSETS_KEY) ?? DEFAULT_ASSETS
  const previous = cachedWidgetSnapshot()
  // One request for every sparkline; a missing chart only blanks that row's line.
  const charts = await getStockCharts(ids, '1D').catch(() => ({}) as StockCharts)
  const rows = await Promise.all(
    ids.map(async (assetId): Promise<WidgetRow | undefined> => {
      try {
        const stock = await getStock(assetId)
        return {
          assetId,
          ticker: stock.ticker,
          name: stock.name,
          priceUsd: stock.priceUsd,
          change24hPct: stock.change24hPct,
          closes: thin(charts[assetId]?.candles.map((c) => c.close) ?? [], SPARK_POINTS),
        }
      } catch {
        // Keep the last good row rather than dropping the stock from the widget.
        return previous?.rows.find((row) => row.assetId === assetId)
      }
    }),
  )
  const loaded = rows.filter((row): row is WidgetRow => Boolean(row))
  if (!loaded.length && previous) return previous

  const snapshot = { rows: loaded, updatedAt: new Date().toISOString(), demo: DEMO_MODE }
  writeJson(SNAPSHOT_KEY, snapshot)
  return snapshot
}

function thin(values: number[], count: number) {
  if (values.length <= count) return values
  const step = (values.length - 1) / (count - 1)
  return Array.from({ length: count }, (_, i) => values[Math.round(i * step)])
}
