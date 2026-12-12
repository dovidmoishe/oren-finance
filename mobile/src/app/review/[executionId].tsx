import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ShieldCheck } from 'lucide-react-native'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { useColors } from '@/components/ui/use-colors'
import { formatAmount, formatUsd, shortAddress } from '@/lib/format'
import { useTradeStore } from '@/store/trade-store'

/**
 * Receipt-style review before the wallet opens: what you get on top, the
 * breakdown in the middle, and the total in bold right above the button.
 */
export default function ReviewSheet() {
  const { executionId } = useLocalSearchParams<{ executionId: string }>()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const entry = useTradeStore((s) => s.pending[executionId])
  const state = useTradeStore((s) => s.signing[executionId])
  const sign = useTradeStore((s) => s.sign)

  useEffect(() => {
    if (state?.status === 'submitted') router.back()
  }, [router, state?.status])

  if (!entry) {
    return (
      <View className="bg-background p-6">
        <Text className="text-base text-muted">This trade is no longer available. Ask Oren for a new quote.</Text>
      </View>
    )
  }
  const { prepared, quote } = entry

  return (
    <View className="gap-5 bg-background px-6 pt-6" style={{ paddingBottom: insets.bottom + 16 }}>
      <View className="items-center gap-1">
        <Text className="text-sm text-muted">{quote?.side === 'sell' ? 'You sell' : 'You buy'}</Text>
        <Text className="text-3xl font-semibold font-money tabular-nums text-foreground">
          {quote ? `${formatAmount(quote.outputAmount, 4)} ${quote.outputSymbol}` : 'Trade'}
        </Text>
        {quote ? <Text className="text-sm text-muted">≈ {formatUsd(quote.estimatedPriceUsd)} per share</Text> : null}
      </View>

      {quote ? (
        <View className="gap-2.5 rounded-[22px] bg-panel-subtle p-4">
          <Row
            label="You get at least"
            value={
              quote.minimumOutputAmount
                ? `${formatAmount(quote.minimumOutputAmount, 6)} ${quote.outputSymbol}`
                : `${(quote.slippageBps / 100).toFixed(2)}% max slippage`
            }
          />
          <Row label="Price impact" value={`${quote.priceImpactPercent.toFixed(2)}%`} />
          <Row label="Network fee" value={formatUsd(quote.networkFeeUsd)} />
          <Row label="Route" value={quote.provider} />
          <Row label="From wallet" value={shortAddress(prepared.wallet)} />
          <View className="my-1 h-px bg-border" />
          <View className="flex-row justify-between">
            <Text className="text-base font-semibold text-foreground">You pay</Text>
            <Text className="text-base font-semibold font-money tabular-nums text-foreground">
              {formatAmount(quote.inputAmount, 2)} {quote.inputSymbol}
            </Text>
          </View>
        </View>
      ) : null}

      <View className="flex-row gap-2">
        <ShieldCheck size={16} color={colors.muted} />
        <Text className="flex-1 text-sm text-muted">
          Your wallet opens next. Nothing is sent until you approve it there.
        </Text>
      </View>
      {state?.status === 'failed' ? <Text className="text-sm text-negative">{state.error}</Text> : null}
      <Button loading={state?.status === 'signing'} onPress={() => void sign(executionId)}>
        Sign in wallet
      </Button>
    </View>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between">
      <Text className="text-sm text-muted">{label}</Text>
      <Text className="text-sm font-medium font-money tabular-nums text-foreground">{value}</Text>
    </View>
  )
}
