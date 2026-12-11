import { RefreshControl, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { AgentCard } from '@/components/agents/agent-card'
import { DescribeAgent } from '@/components/agents/describe-agent'
import { PlaybookRows } from '@/components/agents/playbook-rows'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { Loading, StrategyGate } from '@/components/strategies/parts'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { Text } from '@/components/ui/text'
import { useAskAgent, useDescribeAgent } from '@/hooks/use-agent-chat'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { splitAgents } from '@/lib/agents'
import { useStrategies, useStrategyRuns } from '@/store/strategies-queries'
import type { StrategyRunSummary } from '@/types/strategies'

export default function AgentsScreen() {
  return (
    <StrategyGate>
      <AgentsHome />
    </StrategyGate>
  )
}

function AgentsHome() {
  const strategies = useStrategies()
  const runs = useStrategyRuns()
  const pull = usePullRefresh(() => Promise.all([strategies.refetch(), runs.refetch()]))
  const router = useRouter()
  const ask = useAskAgent()
  const describe = useDescribeAgent()
  const space = useFloatingBarSpace()

  if (strategies.isPending || runs.isPending) return <Loading />

  const list = strategies.data?.strategies ?? []
  const builtIn = list.filter((s) => s.authorKind === 'oren')
  const mine = list.filter((s) => s.authorKind !== 'oren')
  const { active, ended } = splitAgents(runs.data ?? [])
  const none = active.length === 0 && ended.length === 0
  const error = strategies.error ?? runs.error
  const openPlaybook = (versionId: string) => router.push({ pathname: '/playbook/[versionId]', params: { versionId } })
  const card = (run: StrategyRunSummary, index: number) => (
    <AgentCard
      key={run.id}
      run={run}
      index={index}
      onOpen={() => router.push({ pathname: '/agent/[runId]', params: { runId: run.id } })}
      onAsk={() => ask({ id: run.id, name: run.name })}
    />
  )

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="gap-8 px-5 pt-2"
        contentContainerStyle={{ paddingBottom: space }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl {...pull} />}
      >
        <Text className="text-[15px] leading-[22px] text-muted">
          Agents trade paper money by rules you approve. Describe one to Oren, or start from a playbook.
        </Text>
        {error ? <Text className="text-[14px] text-negative">{error.message}</Text> : null}

        <DescribeAgent onSubmit={describe} />

        {none ? (
          <Text className="text-[15px] text-muted">Your first agent starts with $10,000 of paper money.</Text>
        ) : (
          <View className="gap-3">
            <Heading>Your agents</Heading>
            {active.map(card)}
            {ended.length ? (
              <DisclosureGroup>
                <Disclosure first title="Ended" detail={String(ended.length)}>
                  {ended.map(card)}
                </Disclosure>
              </DisclosureGroup>
            ) : null}
          </View>
        )}

        <View className="gap-4">
          <Heading>Start from a playbook</Heading>
          <PlaybookRows title="From Oren" playbooks={builtIn} onOpen={openPlaybook} />
          <PlaybookRows title="Your playbooks" playbooks={mine} onOpen={openPlaybook} />
        </View>
      </ScrollView>
      <FloatingBar />
    </View>
  )
}

function Heading({ children }: { children: string }) {
  return <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">{children}</Text>
}
