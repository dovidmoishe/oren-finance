import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { CheckCircle2, XCircle } from 'lucide-react-native'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { formatAmount, formatUsd } from '@/lib/format'
import { useTradeStore } from '@/store/trade-store'
import type { ExecutionPreparedTransaction, QuoteResponse } from '@/types'

/** A prepared swap waiting for the user's signature. The full receipt and signing live on the review sheet. */
export function TradeCard({ prepared, quote }: { prepared: ExecutionPreparedTransaction; quote?: QuoteResponse }) {
  const router = useRouter()
  const colors = useColors()
  const stage = useTradeStore((s) => s.stage)
  const state = useTradeStore((s) => s.signing[prepared.executionId])
  const retryConfirm = useTradeStore((s) => s.retryConfirm)

  useEffect(() => stage(prepared, quote), [stage, prepared, quote])

  const sent = state?.status === 'submitted' || state?.status === 'confirmed'
  const review = () => router.push({ pathname: '/review/[executionId]', params: { executionId: prepared.executionId } })

  return (
    <View className="gap-3 rounded-[20px] border border-border bg-panel p-3.5">
      {quote ? (
        <View className="flex-row items-center gap-2.5">
          <StockLogo ticker={quote.ticker} size={28} />
          <View className="flex-1">
            <Text className="text-[14px] font-semibold text-foreground">
              {quote.side === 'sell' ? 'Sell' : 'Buy'} {quote.ticker}
            </Text>
            <Text className="font-money text-[12px] tabular-nums text-muted">
              {formatAmount(quote.outputAmount, 4)} {quote.outputSymbol} · {(quote.slippageBps / 100).toFixed(1)}% max
              slip
            </Text>
          </View>
          <Text className="font-money text-[17px] font-semibold tabular-nums text-foreground">
            {formatUsd(quote.amountUsd ?? quote.inputAmount)}
          </Text>
        </View>
      ) : null}

      {sent && state?.confirmError ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-2">
            <CheckCircle2 size={16} color={colors.foreground} />
            <Text className="flex-1 text-[13px] text-foreground">{state.confirmError}</Text>
          </View>
          <Button size="sm" variant="secondary" onPress={() => void retryConfirm(prepared.executionId)}>
            Retry
          </Button>
        </View>
      ) : sent ? (
        <View className="flex-row items-center gap-2">
          <CheckCircle2 size={16} color={colors.foreground} />
          <Text className="flex-1 text-[13px] font-medium text-foreground">
            {state?.error ?? 'Sent. Waiting for the network.'}
          </Text>
        </View>
      ) : state?.status === 'failed' ? (
        <View className="gap-2">
          <View className="flex-row items-center gap-2">
            <XCircle size={16} color={colors.negative} />
            <Text className="flex-1 text-[13px] text-foreground">{state.error}</Text>
          </View>
          <Button size="sm" variant="secondary" onPress={review}>
            Try again
          </Button>
        </View>
      ) : (
        <Button size="sm" loading={state?.status === 'signing'} onPress={review}>
          Review and sign
        </Button>
      )}
    </View>
  )
}
