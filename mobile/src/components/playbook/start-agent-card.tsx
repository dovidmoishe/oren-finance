import { View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { AGENT_NAME_MAX, PAPER_FUNDS_LABEL } from '@/lib/agents'
import { TestLauncher } from './try-on-history'
import type { PlaybookSetup } from './use-playbook-setup'

/** The playbook page's main card: name the agent and start it, or try the rules on history first. */
export function StartAgentCard({
  setup,
  versionId,
  defaultName,
}: {
  setup: PlaybookSetup
  versionId: string
  defaultName: string
}) {
  const colors = useColors()
  const problem =
    setup.errors[0] ??
    setup.startError ??
    (setup.runnable ? null : 'This playbook has not passed its checks, so it cannot run.')
  return (
    <View className="gap-3 rounded-[24px] border border-border bg-panel p-4">
      <Text className="text-[13px] font-semibold text-muted">Name your agent</Text>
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
      <Button disabled={!setup.runnable || setup.errors.length > 0} loading={setup.starting} onPress={setup.startAgent}>
        {`Start agent with ${PAPER_FUNDS_LABEL} paper money`}
      </Button>
      <View className="my-1 h-px bg-border" />
      <TestLauncher
        versionId={versionId}
        params={setup.params}
        assets={setup.assets}
        disabled={setup.errors.length > 0}
      />
    </View>
  )
}
