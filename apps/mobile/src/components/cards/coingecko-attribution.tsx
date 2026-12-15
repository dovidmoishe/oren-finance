import { Text } from '@/components/ui/text'

/** CoinGecko requires attribution wherever its data is shown. */
export function CoinGeckoAttribution({ source }: { source?: string }) {
  if (source && /demo/i.test(source)) return <Text className="text-xs text-muted">Demo data</Text>
  if (source && !/coingecko/i.test(source)) {
    return <Text className="text-xs text-muted">Data from {source}</Text>
  }
  return <Text className="text-xs text-muted">Data from CoinGecko</Text>
}
