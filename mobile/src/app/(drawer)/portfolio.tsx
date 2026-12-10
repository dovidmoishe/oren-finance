import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { ArrowUpRight, ChartPie, Plus, Wallet, type LucideIcon } from 'lucide-react-native'
import { useState } from 'react'
import { DepositSheet } from '@/components/portfolio/deposit-sheet'
import { ChangeText } from '@/components/ui/change-text'
import { FloatingBar, useFloatingBarSpace, type FloatingAction } from '@/components/ui/floating-bar'
import { DemoBadge } from '@/components/ui/demo-badge'
import { Money } from '@/components/ui/money'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { formatAmount } from '@/lib/format'
import { usePortfolio } from '@/store/portfolio-queries'
import { useComposerDraft } from '@/store/composer-draft-store'
import { useWalletStore } from '@/store/wallet-store'
import type { PortfolioPosition } from '@/types'
import { haptic } from '@/services/haptics'
import { usePullRefresh } from '@/hooks/use-pull-refresh'

export default function PortfolioScreen() {
  const colors = useColors()
  const address = useWalletStore((s) => s.address)
  const { data: portfolio, isPending, error, refetch } = usePortfolio(address)
  const pull = usePullRefresh(refetch)
  const router = useRouter()
  const startDraft = useComposerDraft((s) => s.start)
  const space = useFloatingBarSpace()
  const [depositing, setDepositing] = useState(false)
  const actions: FloatingAction[] = [
    ...(address ? [{ label: 'Deposit', icon: Plus, onPress: () => setDepositing(true) }] : []),
    {
      label: 'Buy',
      icon: ArrowUpRight,
      onPress: () => {
        // Buying happens in chat, where Oren quotes it and you approve it.
        startDraft('Buy ')
        router.navigate('/')
      },
    },
  ]

  if (!portfolio && isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={colors.muted} />
      </View>
    )
  }

  const stocksValue = portfolio?.positions.reduce((sum, p) => sum + p.valueUsd, 0)

  return (
    <View className="flex-1 bg-background">
      <FlatList
        className="flex-1 bg-background"
        contentContainerStyle={{ paddingBottom: space }}
        data={portfolio?.positions ?? []}
        keyExtractor={(p) => p.assetId}
        refreshControl={<RefreshControl {...pull} />}
        ListHeaderComponent={
          <View className="px-5 pb-2 pt-5">
            <Text className="text-[15px] text-muted">Total value</Text>
            <Money value={portfolio?.totalValueUsd} className="mt-1 text-[52px] font-semibold leading-[58px]" />
            {portfolio?.changePct !== undefined ? (
              <View className="mt-1.5 flex-row items-center gap-1.5">
                <ChangeText value={portfolio.changePct} className="text-[15px]" />
                <Text className="text-[15px] text-muted">today</Text>
              </View>
            ) : null}
            <DemoBadge className="mt-2" />
            {error ? <Text className="mt-2 text-sm text-negative">{error.message}</Text> : null}

            <View className="mt-7 flex-row gap-2.5">
              <SummaryTile icon={Wallet} label="Cash" value={portfolio?.cashValueUsd} index={0} />
              <SummaryTile icon={ChartPie} label="Stocks" value={stocksValue} index={1} />
            </View>

            <View className="mb-1 mt-9 flex-row items-baseline justify-between">
              <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">Holdings</Text>
              {portfolio?.positions.length ? (
                <Text className="font-money text-[13px] tabular-nums text-muted">{portfolio.positions.length}</Text>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={<EmptyHoldings />}
        renderItem={({ item, index }) => <HoldingRow position={item} index={index} />}
      />
      <FloatingBar actions={actions} />
      {address ? <DepositSheet open={depositing} address={address} onClose={() => setDepositing(false)} /> : null}
    </View>
  )
}

function SummaryTile({
  icon: Icon,
  label,
  value,
  index,
}: {
  icon: LucideIcon
  label: string
  value?: number
  index: number
}) {
  const colors = useColors()
  return (
    <Animated.View entering={FadeInDown.delay(60 * index).duration(320)} className="flex-1">
      <View className="gap-4 rounded-[20px] border border-border bg-panel p-4">
        <View className="size-9 items-center justify-center rounded-full bg-brand-soft">
          <Icon size={17} color={colors.brand} strokeWidth={2} />
        </View>
        <View className="gap-0.5">
          <Text className="text-[14px] text-muted">{label}</Text>
          <Money value={value} className="text-[22px] font-semibold" />
        </View>
      </View>
    </Animated.View>
  )
}

function HoldingRow({ position: p, index }: { position: PortfolioPosition; index: number }) {
  const router = useRouter()
  // Allocation is a 0–100 share computed by the server; clamp so a rounding overshoot never spills the track.
  const share = Math.max(0, Math.min(100, p.allocationPct))
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 8)).duration(280)}>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/stock/[assetId]', params: { assetId: p.assetId } })}
        onPressIn={haptic.tap}
        className="gap-3 px-5 py-3.5 active:bg-default"
      >
        <View className="flex-row items-center gap-3">
          <StockLogo ticker={p.ticker} uri={p.logoUrl} size={40} />
          <View className="flex-1">
            <Text className="text-[17px] font-semibold text-foreground">{p.ticker}</Text>
            <Text numberOfLines={1} className="text-[14px] text-muted">
              {p.name}
            </Text>
          </View>
          <View className="items-end">
            <Money value={p.valueUsd} className="text-[17px] font-semibold" />
            <ChangeText value={p.change24hPct} className="text-[14px]" />
          </View>
        </View>
        <View className="flex-row items-center gap-2 pl-[52px]">
          <View className="h-1 flex-1 overflow-hidden rounded-full bg-default">
            <View className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
          </View>
          <Text className="font-money text-[13px] tabular-nums text-muted">
            {formatAmount(p.quantity, 4)} sh · {share.toFixed(0)}%
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  )
}

function EmptyHoldings() {
  const router = useRouter()
  return (
    <View className="mx-5 mt-2 items-start gap-1 rounded-[20px] border border-border bg-panel p-5">
      <Text className="text-[17px] font-semibold text-foreground">No stocks yet</Text>
      <Text className="text-[15px] text-muted">Ask Oren to find one worth a look.</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.navigate('/')}
        onPressIn={haptic.tap}
        className="mt-3 h-10 justify-center rounded-full bg-ink px-4 active:opacity-80"
      >
        <Text className="text-[15px] font-semibold text-ink-foreground">Ask Oren</Text>
      </Pressable>
    </View>
  )
}
