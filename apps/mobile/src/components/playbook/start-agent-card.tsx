import { View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { AGENT_NAME_MAX, PAPER_FUNDS_LABEL } from '@/lib/agents'
import type { PlaybookSetup } from './use-playbook-setup'

/** The playbook page's main action: name the agent and start it on paper money. */
export function StartAgentCard({ setup, defaultName }: { setup: PlaybookSetup; defaultName: string }) {
  const colors = useColors()
  const problem =
    setup.startErrors[0] ??
    setup.startError ??
    (setup.runnable ? null : 'This playbook has not passed its checks, so it cannot run.')
  return (
    <View className="gap-3">
      <Text className="text-[13px] font-medium text-muted">Name your agent</Text>
      <TextInput
        value={setup.name}
        onChangeText={setup.setName}
        maxLength={AGENT_NAME_MAX + 10}
        placeholder={defaultName}
        placeholderTextColor={colors.muted}
        accessibilityLabel="Agent name"
        className="h-12 rounded-[14px] bg-panel-subtle px-3 text-[17px] font-semibold text-foreground"
      />
      {problem ? <Text className="text-[13px] text-negative">{problem}</Text> : null}
      <Button
        disabled={!setup.runnable || setup.startErrors.length > 0}
        loading={setup.starting}
        onPress={setup.startAgent}
      >
        {`Start agent with ${PAPER_FUNDS_LABEL} paper money`}
      </Button>
      <Text className="text-center text-[12px] text-muted">
        Paper only. Oren runs the rules on its servers. AI providers may receive checks and limits for alerts under
        their retention policies.
      </Text>
    </View>
  )
}
