import { useState, type ComponentRef, type Ref } from 'react'
import { Image, View } from 'react-native'
import { ScopedTheme } from 'uniwind'
import { CoinGeckoAttribution } from '@/components/cards/coingecko-attribution'
import { AreaChart } from '@/components/stock/area-chart'
import { ChangePill } from '@/components/ui/change-pill'
import { Mascot } from '@/components/ui/mascot'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { formatUsd } from '@/lib/format'
import type { StockDetail } from '@/types'

/** Each painting keeps the white card off its scenery: the valley's sits high, the lake's low. */
export const PAINTINGS = {
  valley: { source: require('@/assets/images/valley.webp'), cardAtTop: false },
  lake: { source: require('@/assets/images/lake.webp'), cardAtTop: true },
} as const
export type Painting = keyof typeof PAINTINGS

type Props = { stock: StockDetail; closes: number[]; painting: Painting; ref?: Ref<ComponentRef<typeof View>> }

/**
 * The image people post: today's price and line on a white card, set on an Oren painting.
 * Always light, like the paintings. Square-cornered so the exported PNG has no transparent
 * edges; the screen rounds the preview.
 */
export function StockShareCard({ stock, closes, painting, ref }: Props) {
  const top = PAINTINGS[painting].cardAtTop
  // Sized from layout: a bare absolute fill drew the painting at its pixel size, cropped to a corner.
  const [size, setSize] = useState({ width: 0, height: 0 })
  const mark = (
    <View className="flex-row items-center gap-1.5">
      <Mascot size={22} />
      <Text className="text-[14px] font-semibold text-foreground">Oren</Text>
    </View>
  )
  const card = (
    <View className="overflow-hidden rounded-[24px] bg-panel pt-4">
      <View className="flex-row items-center gap-2.5 px-4">
        <StockLogo ticker={stock.ticker} uri={stock.logoUrl} size={32} />
        <View className="flex-1">
          <Text className="text-[15px] font-semibold text-foreground">{stock.ticker}</Text>
          <Text numberOfLines={1} className="text-[12px] text-muted">
            {stock.name}
          </Text>
        </View>
      </View>
      <View className="mt-3 flex-row items-center justify-between px-4">
        <Text className="font-money text-[32px] font-semibold tabular-nums tracking-tighter text-foreground">
          {formatUsd(stock.priceUsd)}
        </Text>
        <ChangePill value={stock.change24hPct} />
      </View>
      <Text className="px-4 text-[12px] text-muted">today</Text>
      <View className="mt-2">
        <AreaChart values={closes} height={72} change={stock.change24hPct} />
      </View>
      <View className="flex-row items-center justify-between border-t border-border px-4 py-2.5">
        <Text className="text-[12px] font-medium text-foreground">oren.finance</Text>
        <CoinGeckoAttribution source={stock.marketData?.source} />
      </View>
    </View>
  )

  return (
    <ScopedTheme theme="light">
      <View
        ref={ref}
        collapsable={false}
        onLayout={(e) => setSize(e.nativeEvent.layout)}
        className="aspect-[4/5] w-full justify-between p-5"
      >
        <Image
          source={PAINTINGS[painting].source}
          resizeMode="cover"
          className="absolute left-0 top-0"
          style={{ width: size.width, height: size.height }}
        />

        {top ? card : mark}
        {top ? mark : card}
      </View>
    </ScopedTheme>
  )
}
