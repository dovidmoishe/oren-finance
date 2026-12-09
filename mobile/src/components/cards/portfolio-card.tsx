import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Card } from '@/components/ui/card'
import { ChangePill } from '@/components/ui/change-pill'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { formatUsd } from '@/lib/format'
import type { PortfolioSummary } from '@/types'

export function PortfolioCard({ portfolio }: { portfolio: PortfolioSummary }) {
  const router = useRouter()
  return (
    <Card onPress={() => router.push('/portfolio')} className="p-4">
      <Text className="text-[13px] text-muted">Portfolio value</Text>
      <Text className="mt-0.5 font-money text-[28px] font-semibold tabular-nums tracking-tight text-foreground">
        {formatUsd(portfolio.totalValueUsd)}
      </Text>
      <View className="mt-3 gap-3">
        {portfolio.positions.slice(0, 4).map((p) => (
          <View key={p.assetId} className="flex-row items-center gap-3">
            <StockLogo ticker={p.ticker} uri={p.logoUrl} size={32} />
            <View className="flex-1">
              <Text className="text-[15px] font-semibold text-foreground">{p.ticker}</Text>
              <Text className="font-money text-[12px] tabular-nums text-muted">
                {p.allocationPct.toFixed(0)}% of portfolio
              </Text>
            </View>
            <View className="items-end gap-0.5">
              <Text className="font-money text-[15px] font-medium tabular-nums text-foreground">
                {formatUsd(p.valueUsd)}
              </Text>
              <ChangePill value={p.change24hPct} size="sm" />
            </View>
          </View>
        ))}
      </View>
    </Card>
  )
}
