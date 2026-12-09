import { ActivityIndicator, FlatList, Image, Pressable, RefreshControl, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useRouter } from 'expo-router'
import { ChangeText } from '@/components/ui/change-text'
import { DemoBadge } from '@/components/ui/demo-badge'
import { useColors } from '@/components/ui/use-colors'
import { formatAmount, formatUsd } from '@/lib/format'
import { usePortfolio } from '@/store/portfolio-queries'
import { useWalletStore } from '@/store/wallet-store'

export default function PortfolioScreen() {
  const router = useRouter()
  const colors = useColors()
  const address = useWalletStore((s) => s.address)
  const { data: portfolio, isPending, isRefetching, error, refetch } = usePortfolio(address)

  if (!portfolio && isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={colors.muted} />
      </View>
    )
  }

  return (
    <FlatList
      className="flex-1 bg-background"
      data={portfolio?.positions ?? []}
      keyExtractor={(p) => p.assetId}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
      ListHeaderComponent={
        <View className="gap-1 px-4 pb-4 pt-2">
          <Text className="text-sm text-muted">Total value</Text>
          <Text className="text-4xl font-semibold font-money tabular-nums text-foreground">
            {formatUsd(portfolio?.totalValueUsd)}
          </Text>
          <Text className="text-sm text-muted">Cash {formatUsd(portfolio?.cashValueUsd)}</Text>
          <View className="mt-2">
            <DemoBadge />
          </View>
          {error ? <Text className="mt-2 text-sm text-negative">{error.message}</Text> : null}
        </View>
      }
      ListEmptyComponent={<Text className="px-4 text-base text-muted">No stocks yet. Ask Oren to find one.</Text>}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/stock/[assetId]', params: { assetId: item.assetId } })}
          className="flex-row items-center gap-3 px-4 py-3 active:bg-default"
        >
          {item.logoUrl ? (
            <Image source={{ uri: item.logoUrl }} className="size-10 rounded-full bg-default" />
          ) : (
            <View className="size-10 items-center justify-center rounded-full bg-default">
              <Text className="text-xs font-bold text-foreground">{item.ticker.slice(0, 2)}</Text>
            </View>
          )}
          <View className="flex-1">
            <Text className="text-base font-semibold text-foreground">{item.ticker}</Text>
            <Text className="text-sm text-muted">{formatAmount(item.quantity, 4)} shares</Text>
          </View>
          <View className="items-end">
            <Text className="text-base font-medium font-money tabular-nums text-foreground">
              {formatUsd(item.valueUsd)}
            </Text>
            <ChangeText value={item.change24hPct} className="text-sm" />
          </View>
        </Pressable>
      )}
    />
  )
}
