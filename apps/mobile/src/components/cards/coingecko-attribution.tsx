import { Linking, Pressable } from 'react-native'
import { Text } from '@/components/ui/text'
import { marketDataCredit } from '@/lib/coingecko'

/** CoinGecko requires attribution wherever its data is shown: its phrasing, linked to coingecko.com. */
export function CoinGeckoAttribution({ source }: { source?: string }) {
  const credit = marketDataCredit(source)
  if (credit.kind === 'plain') return <Text className="text-xs text-muted">{credit.text}</Text>
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={credit.lead + credit.name}
      onPress={() => void Linking.openURL(credit.url)}
      hitSlop={8}
    >
      <Text className="text-xs text-muted">
        {credit.lead}
        <Text className="text-xs font-semibold text-foreground">{credit.name}</Text>
      </Text>
    </Pressable>
  )
}
