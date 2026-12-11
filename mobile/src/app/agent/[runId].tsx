import { RefreshControl, ScrollView, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { AgentHeader } from '@/components/agents/agent-header'
import { AgentActivity, AgentNow } from '@/components/agents/agent-now'
import { AgentRules } from '@/components/agents/agent-rules'
import { NeedsYou } from '@/components/agents/needs-you'
import { Loading, StrategyGate } from '@/components/strategies/parts'
import { Text } from '@/components/ui/text'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { queryKeys } from '@/store/query-keys'
import { useStrategies, useStrategyRun, useStrategyRuns } from '@/store/strategies-queries'

export default function AgentScreen() {
  return (
    <StrategyGate>
      <AgentLoader />
    </StrategyGate>
  )
}

function AgentLoader() {
  const { runId } = useLocalSearchParams<{ runId: string }>()
  const run = useStrategyRun(runId)
  const runs = useStrategyRuns()
  const strategies = useStrategies()
  const client = useQueryClient()
  // The agent's key prefixes its findings, so one refresh brings both.
  const pull = usePullRefresh(() =>
    Promise.all([client.refetchQueries({ queryKey: queryKeys.strategyRun(runId) }), runs.refetch()]),
  )
  if (run.isPending) return <Loading />
  if (!run.data)
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="text-center text-[15px] text-muted">{run.error?.message ?? 'Could not load'}</Text>
      </View>
    )
  const versionId = runs.data?.find((r) => r.id === runId)?.versionId
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-8 px-5 pb-14 pt-2"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl {...pull} />}
    >
      <AgentHeader run={run.data} />
      <NeedsYou runId={run.data.id} ended={run.data.status === 'ended'} />
      <AgentNow run={run.data} />
      <AgentActivity run={run.data} />
      <AgentRules
        key={run.data.id}
        run={run.data}
        versionId={versionId}
        maxCostBudgetPct={strategies.data?.maxCostBudgetPct ?? 2}
      />
      <Text className="text-[12px] leading-[17px] text-muted">
        Paper money: nothing is bought or sold. Past checks describe the rules, not what they will return.
      </Text>
    </ScrollView>
  )
}
