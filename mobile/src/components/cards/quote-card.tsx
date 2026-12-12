import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { Button } from '@/components/ui/button'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { formatAmount, formatUsd } from '@/lib/format'
import { secondsLeft } from '@/lib/quote'
import { haptic } from '@/services/haptics'
import { useReviewQuote } from '@/store/quote-review'
import type { QuoteResponse } from '@/types'
import { TradeCard } from './trade-card'

/**
 * A quote from chat with a Review button. Review prepares the trade for your wallet
 * (re-quoting first if this one expired) and opens the review sheet to sign it. Once
 * prepared, the card becomes the trade card that follows the signing.
 */
export function QuoteCard({ quote }: { quote: QuoteResponse }) {
  const router = useRouter()
  const review = useReviewQuote()
  const left = useSecondsLeft(quote)
  const buy = quote.side === 'buy'

  if (review.data) return <TradeCard prepared={review.data.prepared} quote={review.data.quote} />

  const open = () =>
    review.mutate(quote, {
      onSuccess: ({ prepared }) =>
        router.push({ pathname: '/review/[executionId]', params: { executionId: prepared.executionId } }),
      onError: () => haptic.error(),
    })

  return (
    <View className="gap-3 rounded-[20px] border border-border bg-panel p-3.5">
      <View className="flex-row items-center gap-2.5">
        <StockLogo ticker={quote.ticker} size={28} />
        <View className="flex-1">
          <Text className="text-[14px] font-semibold text-foreground">
            {buy ? 'Buy' : 'Sell'} {quote.ticker}
          </Text>
          <Text className="font-money text-[12px] tabular-nums text-muted">
            ≈ {formatAmount(buy ? quote.outputAmount : quote.inputAmount, 6)}{' '}
            {buy ? quote.outputSymbol : quote.inputSymbol}
            {' · '}
            {formatUsd(quote.estimatedPriceUsd)} each
          </Text>
        </View>
        <Text className="font-money text-[17px] font-semibold tabular-nums text-foreground">
          {formatUsd(quote.amountUsd)}
        </Text>
      </View>
      {review.error ? <Text className="text-[13px] text-negative">{review.error.message}</Text> : null}
      <Button size="sm" loading={review.isPending} onPress={open}>
        {left > 0 ? `Review · ${left}s` : 'Review with a fresh quote'}
      </Button>
    </View>
  )
}

/** Seconds until the quote expires, ticking once a second while it is live. */
function useSecondsLeft(quote: QuoteResponse) {
  const [left, setLeft] = useState(() => secondsLeft(quote))
  useEffect(() => {
    const timer = setInterval(() => {
      const next = secondsLeft(quote)
      setLeft(next)
      if (next === 0) clearInterval(timer)
    }, 1000)
    return () => clearInterval(timer)
  }, [quote])
  return left
}
