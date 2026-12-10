import { Pressable, View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { BarSpark } from '@/components/stock/bar-spark'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useStock, useStockChart } from '@/store/stock-queries'
import { haptic } from '@/services/haptics'

/** Four stocks to start from, live: price with quiet cents, today's move and today's bars. */
export const HOME_ASSETS = ['nvidia', 'apple', 'tesla', 'invesco-qqq'] as const

const GUTTER = 16
const GAP = 10

export function MarketTiles() {
  const { width } = useWindowDimensions()
  // Two columns; the width is measured at runtime, so it is passed as a style.
  const tileWidth = (width - GUTTER * 2 - GAP) / 2
  return (
    <View className="flex-row flex-wrap gap-2.5 px-4">
      {HOME_ASSETS.map((assetId, index) => (
        <Animated.View
          key={assetId}
          entering={FadeInDown.delay(80 + index * 50).duration(380)}
          style={{ width: tileWidth }}
        >
          <MarketTile assetId={assetId} />
        </Animated.View>
      ))}
    </View>
  )
}

function MarketTile({ assetId }: { assetId: string }) {
  const router = useRouter()
  const { data: stock } = useStock(assetId)
  const { data: candles } = useStockChart(assetId, '1D')
  const ticker = stock?.ticker ?? ''

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={stock ? `Open ${stock.name}` : 'Open stock'}
      onPress={() => router.push({ pathname: '/stock/[assetId]', params: { assetId } })}
      onPressIn={haptic.tap}
      className="gap-2.5 rounded-[20px] border border-border bg-panel p-3.5 active:opacity-80"
    >
      <View className="flex-row items-center gap-2">
        {stock ? (
          <StockLogo ticker={ticker} uri={stock.logoUrl} size={26} />
        ) : (
          <View className="size-[26px] rounded-[8px] bg-default" />
        )}
        <Text numberOfLines={1} className="flex-1 text-[13px] font-semibold text-foreground">
          {ticker || ' '}
        </Text>
        <ChangeText value={stock?.change24hPct} className="text-[12px]" />
      </View>
      <Money value={stock?.priceUsd} className="text-[22px] font-semibold" />
      <BarSpark values={candles?.map((c) => c.close) ?? []} height={30} change={stock?.change24hPct} bars={24} />
    </Pressable>
  )
}
