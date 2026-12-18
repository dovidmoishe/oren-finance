import { ActivityIndicator, Alert, Pressable, View } from 'react-native'
import { LegendList } from '@legendapp/list/react-native'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { Text } from '@/components/ui/text'
import { Bell, Trash2 } from 'lucide-react-native'
import { useColors } from '@/components/ui/use-colors'
import { formatUsd } from '@/lib/format'
import { useDeletePriceAlert, usePriceAlerts } from '@/store/alerts-queries'
import type { PriceAlert } from '@/types'
import { haptic } from '@/services/haptics'
import { usePullRefresh } from '@/hooks/use-pull-refresh'

const STATE_LABEL: Record<PriceAlert['state'], string> = {
  active: 'Watching',
  triggered: 'Sent',
  failed: 'Could not send',
}

export default function AlertsScreen() {
  const colors = useColors()
  const { data, isPending, error, refetch } = usePriceAlerts()
  const pull = usePullRefresh(refetch)
  const remove = useDeletePriceAlert()
  const space = useFloatingBarSpace()

  if (isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator color={colors.muted} />
      </View>
    )
  }

  return (
    <View className="flex-1 bg-background">
      <LegendList
        data={data?.alerts ?? []}
        keyExtractor={(a) => a.id}
        estimatedItemSize={64}
        // Grow so the empty state centres on the screen; the padding clears the floating bar.
        contentContainerStyle={{ flexGrow: 1, paddingBottom: space }}
        {...pull}
        ListEmptyComponent={
          <View className="flex-1 items-center justify-center gap-3 px-8">
            <Bell size={28} color={colors.muted} />
            <Text className="text-center text-lg font-semibold text-foreground">No alerts yet</Text>
            <Text className="text-center text-base text-muted">
              {error
                ? error.message
                : data?.enabled === false
                  ? 'Alerts come by email. Sign in with a verified email to set one.'
                  : 'Tap the bell on a stock page and we’ll email you when the price crosses your target.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View className="flex-row items-center gap-3 border-b border-border px-4 py-3">
            <View className="flex-1">
              <Text className="font-money text-base font-semibold tabular-nums text-foreground">
                {item.direction === 'above' ? 'Above' : 'Below'} {formatUsd(Number(item.target))}
              </Text>
              <Text className="text-sm text-muted">
                {item.ticker} · {item.variant} · {STATE_LABEL[item.state]}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${item.ticker} alert`}
              disabled={remove.isPending}
              onPressIn={haptic.tap}
              onPress={() =>
                remove.mutate(item.id, { onError: (e) => Alert.alert('Could not delete the alert', e.message) })
              }
              hitSlop={8}
            >
              <Trash2 size={18} color={colors.muted} />
            </Pressable>
          </View>
        )}
      />
      <FloatingBar />
    </View>
  )
}
