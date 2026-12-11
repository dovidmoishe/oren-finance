import { Pressable, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { MessageCircle } from 'lucide-react-native'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { AGENT_STATUS_LABEL, agentLine } from '@/lib/agents'
import { changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import type { StrategyRunSummary } from '@/types/strategies'
import { AgentAvatar } from './agent-avatar'

/**
 * One agent on the home roster: its face and name, what it is worth on paper, and what it last
 * did in full sentences. Tapping opens it; the quiet chat mark asks it.
 */
export function AgentRow({
  run,
  index,
  onOpen,
  onAsk,
}: {
  run: StrategyRunSummary
  index: number
  onOpen: () => void
  onAsk: () => void
}) {
  const colors = useColors()
  const change = changePct(run.valueUsd, run.startingUsd)
  const ended = run.status === 'ended'
  const needsYou = !ended && run.openFindings > 0
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${run.name}, ${AGENT_STATUS_LABEL[run.status]}${needsYou ? ', needs you' : ''}`}
        onPressIn={haptic.tap}
        onPress={onOpen}
        className="mb-3 flex-row gap-3.5 rounded-3xl bg-panel-subtle p-4 active:opacity-60"
      >
        <AgentAvatar name={run.name} seed={run.id} status={run.status} size={48} />
        <View className="flex-1 gap-1">
          <View className="flex-row items-baseline gap-3">
            <Text numberOfLines={1} className="flex-1 text-[17px] font-semibold text-foreground">
              {run.name}
            </Text>
            <Money value={run.valueUsd ?? undefined} className="text-[17px] font-semibold" />
          </View>
          <View className="flex-row items-baseline gap-3">
            <Text numberOfLines={1} className="flex-1 text-[13px] text-muted">
              {AGENT_STATUS_LABEL[run.status]}
              {needsYou ? (
                // Nested text takes no colour class, so the warning tone is a style.
                <Text style={{ color: colors.warning }}> · Needs you</Text>
              ) : null}
            </Text>
            {change !== null ? (
              <ChangeText value={change} className="text-[13px]" />
            ) : (
              <Text className="text-[13px] text-muted">—</Text>
            )}
          </View>
          <View className="mt-1 flex-row items-start gap-2">
            <Text numberOfLines={2} className="flex-1 text-[14px] leading-[20px] text-muted">
              {agentLine(run)}
            </Text>
            {ended ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Ask ${run.name}`}
                onPressIn={haptic.tap}
                onPress={onAsk}
                hitSlop={8}
                className="-mr-1.5 -mt-1 size-8 items-center justify-center rounded-full active:bg-panel-subtle"
              >
                <MessageCircle size={18} strokeWidth={1.75} color={colors.muted} />
              </Pressable>
            )}
          </View>
        </View>
      </Pressable>
    </Animated.View>
  )
}
