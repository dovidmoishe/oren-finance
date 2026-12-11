import { Pressable, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { MessageCircle } from 'lucide-react-native'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { AGENT_STATUS_LABEL, agentLine, needsYouLabel } from '@/lib/agents'
import { changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import type { StrategyRunSummary } from '@/types/strategies'
import { AgentAvatar } from './agent-avatar'

/** One agent on the home screen: who it is, what it is worth on paper, and what it last did. */
export function AgentCard({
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
        accessibilityLabel={`${run.name}, ${AGENT_STATUS_LABEL[run.status]}, paper money`}
        onPressIn={haptic.tap}
        onPress={onOpen}
        // Pressed is a static style, so the card answers the finger at once without animating.
        style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.985 : 1 }] })}
        className="gap-3 rounded-[24px] bg-panel-subtle p-4 active:opacity-90"
      >
        <View className="flex-row items-center gap-3">
          <AgentAvatar name={run.name} status={run.status} size={44} />
          <View className="flex-1 gap-0.5">
            <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
              {run.name}
            </Text>
            <Text numberOfLines={1} className="text-[13px] text-muted">
              {AGENT_STATUS_LABEL[run.status]} · Paper money
            </Text>
          </View>
          <View className="items-end gap-0.5">
            <Money value={run.valueUsd ?? undefined} className="text-[17px] font-semibold" />
            {change !== null ? (
              <ChangeText value={change} className="text-[13px]" />
            ) : (
              <Text className="text-[13px] text-muted">—</Text>
            )}
          </View>
        </View>

        {needsYou ? <Line run={run} /> : null}
        <View className="flex-row items-end gap-3">
          <View className="flex-1">
            {needsYou ? (
              <View className="flex-row items-center gap-1.5">
                <View className="size-1.5 rounded-full bg-warning" />
                <Text className="text-[13px] font-semibold text-warning">{needsYouLabel(run.openFindings)}</Text>
              </View>
            ) : (
              <Line run={run} />
            )}
          </View>
          {ended ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Ask ${run.name}`}
              onPressIn={haptic.tap}
              onPress={onAsk}
              hitSlop={8}
              className="h-8 flex-row items-center gap-1.5 rounded-full bg-background px-3 active:opacity-60"
            >
              <MessageCircle size={14} strokeWidth={2} color={colors.foreground} />
              <Text className="text-[13px] font-semibold text-foreground">Ask</Text>
            </Pressable>
          )}
        </View>
      </Pressable>
    </Animated.View>
  )
}

/** What the agent last did, or why it waits. */
function Line({ run }: { run: StrategyRunSummary }) {
  return (
    <Text numberOfLines={2} className="text-[14px] leading-[20px] text-muted">
      {agentLine(run)}
    </Text>
  )
}
