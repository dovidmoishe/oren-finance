import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import * as Haptics from 'expo-haptics'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { ChangeText } from '@/components/ui/change-text'
import { AreaChart } from '@/components/stock/area-chart'
import { CoinGeckoAttribution } from './coingecko-attribution'
import { formatUsd } from '@/lib/format'
import { useStockChart } from '@/store/stock-queries'
import type { StockDetail } from '@/types'

/** A compact stock row with today's line. Tap for the full page; hold to share it as an image. */
export function StockCard({ stock }: { stock: StockDetail }) {
  const router = useRouter()
  const { data: candles } = useStockChart(stock.assetId, '1D')

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${stock.name}`}
      accessibilityHint="Hold to share"
      onPress={() => router.push({ pathname: '/stock/[assetId]', params: { assetId: stock.assetId } })}
      onLongPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        router.push({ pathname: '/share/[assetId]', params: { assetId: stock.assetId } })
      }}
      className="overflow-hidden rounded-[20px] border border-border bg-panel active:opacity-80"
    >
      <View className="flex-row items-center gap-2.5 px-3.5 pt-3">
        <StockLogo ticker={stock.ticker} uri={stock.logoUrl} size={28} />
        <View className="flex-1">
          <Text className="text-[14px] font-semibold text-foreground">{stock.ticker}</Text>
          <Text numberOfLines={1} className="text-[12px] text-muted">
            {stock.name}
          </Text>
        </View>
        <View className="items-end">
          <Text className="font-money text-[15px] font-semibold tabular-nums text-foreground">
            {formatUsd(stock.priceUsd)}
          </Text>
          <ChangeText value={stock.change24hPct} className="text-[12px]" />
        </View>
      </View>
      <View className="mt-2">
        <AreaChart values={candles?.map((c) => c.close) ?? []} height={48} change={stock.change24hPct} />
      </View>
      <View className="px-3.5 pb-2.5 pt-1.5">
        <CoinGeckoAttribution source={stock.marketData?.source} />
      </View>
    </Pressable>
  )
}
