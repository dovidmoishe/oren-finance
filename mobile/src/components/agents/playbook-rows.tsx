import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { TickerStack } from '@/components/strategies/ticker-stack'
import { haptic } from '@/services/haptics'
import type { StrategySummary } from '@/types/strategies'

/** Plain rows of playbooks with their stocks beneath the summary, each opening its page. */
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
    <View>
      <Text className="mb-1 text-[13px] font-medium text-muted">{title}</Text>
      {playbooks.map((p, index) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          onPressIn={haptic.tap}
          onPress={() => onOpen(p.versionId)}
          className="min-h-16 flex-row items-center gap-3.5 active:opacity-60"
        >
          <View
            className={cn(
              'flex-1 flex-row items-center gap-3 self-stretch py-3',
              index > 0 && 'border-t border-border',
            )}
          >
            <View className="flex-1 gap-0.5">
              <Text numberOfLines={1} className="text-[16px] font-medium text-foreground">
                {p.name}
              </Text>
              <Text numberOfLines={1} className="text-[13px] text-muted">
                {p.summary}
              </Text>
              {p.defaultAssets.length > 0 && (
                <View className="mt-1.5 self-start">
                  <TickerStack tickers={p.defaultAssets} size={22} max={3} />
                </View>
              )}
            </View>
            <ChevronRight size={16} color={colors.muted} />
          </View>
        </Pressable>
      ))}
    </View>
  )
}
