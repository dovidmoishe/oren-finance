import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { needsYouLine } from '@/lib/agents'
import { haptic } from '@/services/haptics'
import type { StrategyRunSummary } from '@/types/strategies'
import { AgentAvatar } from './agent-avatar'

/** The agents waiting on the user, first on the home screen, each a tap from its page. */
export function NeedsYouStrip({ runs, onOpen }: { runs: StrategyRunSummary[]; onOpen: (id: string) => void }) {
  const colors = useColors()
  if (!runs.length) return null
  return (
    <View className="rounded-[24px] bg-brand-soft p-1.5">
      <View className="flex-row items-center gap-2 px-3 pb-1 pt-2.5">
        <View className="size-1.5 rounded-full bg-warning" />
        <Text className="text-[13px] font-semibold text-brand-text">Needs you</Text>
      </View>
      {runs.map((run) => (
        <Pressable
          key={run.id}
          accessibilityRole="button"
          onPressIn={haptic.tap}
          onPress={() => onOpen(run.id)}
          className="min-h-14 flex-row items-center gap-3 rounded-[18px] px-3 py-2.5 active:bg-background"
        >
          <AgentAvatar name={run.name} seed={run.id} size={32} />
          <Text numberOfLines={2} className="flex-1 text-[15px] font-medium leading-[20px] text-foreground">
            {needsYouLine(run.name, run.openFindings)}
          </Text>
          <ChevronRight size={17} color={colors.muted} />
        </Pressable>
      ))}
    </View>
  )
}
