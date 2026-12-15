import { View } from 'react-native'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useTickerLogos } from '@/store/stock-queries'

/** A strategy's stocks as overlapping logos, the first few shown and the rest counted. */
export function TickerStack({ tickers, size = 28, max = 4 }: { tickers: string[]; size?: number; max?: number }) {
  const shown = tickers.slice(0, max)
  const logos = useTickerLogos(shown)
  const rest = tickers.length - shown.length
  const overlap = Math.round(size * 0.28)
  const ring = { borderRadius: size * 0.34 + 2 }
  return (
    <View className="flex-row items-center">
      {shown.map((ticker, i) => (
        <View
          key={ticker}
          className="border-2 border-background bg-background"
          style={[ring, { marginLeft: i ? -overlap : 0, zIndex: shown.length - i }]}
        >
          <StockLogo ticker={ticker} uri={logos[ticker]} size={size} className="border border-border" />
        </View>
      ))}
      {rest > 0 ? (
        <View
          className="items-center justify-center border-2 border-background bg-default"
          style={[ring, { width: size + 4, height: size + 4, marginLeft: -overlap }]}
        >
          <Text className="font-money text-[11px] font-semibold tabular-nums text-muted">+{rest}</Text>
        </View>
      ) : null}
    </View>
  )
}
