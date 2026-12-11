import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { TickerStack } from '@/components/strategies/ticker-stack'
import { haptic } from '@/services/haptics'
import type { StrategySummary } from '@/types/strategies'

/** Compact rows of playbooks, each opening its page. */
export function PlaybookRows({
  title,
  playbooks,
  onOpen,
}: {
  title: string
  playbooks: StrategySummary[]
  onOpen: (versionId: string) => void
}) {
  const colors = useColors()
  if (!playbooks.length) return null
  return (
    <View className="gap-1">
      <Text className="mb-1 text-[15px] font-semibold text-muted">{title}</Text>
      <View className="overflow-hidden rounded-[22px] bg-panel-subtle">
        {playbooks.map((p, index) => (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            onPressIn={haptic.tap}
            onPress={() => onOpen(p.versionId)}
            className={
              index === 0
                ? 'min-h-14 flex-row items-center gap-3 px-4 py-3 active:opacity-60'
                : 'min-h-14 flex-row items-center gap-3 border-t border-border px-4 py-3 active:opacity-60'
            }
          >
            <View className="flex-1 gap-0.5">
              <Text numberOfLines={1} className="text-[16px] font-medium text-foreground">
                {p.name}
              </Text>
              <Text numberOfLines={1} className="text-[13px] text-muted">
                {p.summary}
              </Text>
            </View>
            {p.defaultAssets.length ? <TickerStack tickers={p.defaultAssets} size={22} max={3} /> : null}
            <ChevronRight size={16} color={colors.muted} />
          </Pressable>
        ))}
      </View>
    </View>
  )
}
