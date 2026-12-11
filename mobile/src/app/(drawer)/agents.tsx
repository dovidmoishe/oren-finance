import { useState, type ReactNode } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { useRouter } from 'expo-router'
import { AgentCard } from '@/components/agents/agent-card'
import { DescribeAgent } from '@/components/agents/describe-agent'
import { PlaybookRows } from '@/components/agents/playbook-rows'
import { Loading, StrategyGate } from '@/components/strategies/parts'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useAskAgent, useDescribeAgent } from '@/hooks/use-agent-chat'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { PAPER_FUNDS_LABEL, splitAgents } from '@/lib/agents'
import { haptic } from '@/services/haptics'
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
        contentContainerClassName="gap-10 px-5 pt-2"
        contentContainerStyle={{ paddingBottom: space }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl {...pull} />}
      >
        <Text className="text-[15px] leading-[22px] text-muted">
          Agents trade paper money by rules you approve. Nothing real is bought or sold.
        </Text>
        {error ? <Text className="text-[14px] text-negative">{error.message}</Text> : null}

        {none ? (
          <FirstAgent />
        ) : (
          <View className="gap-3">
            <Heading>Your agents</Heading>
            {active.map(card)}
            {ended.length ? <EndedAgents count={ended.length}>{ended.map(card)}</EndedAgents> : null}
          </View>
        )}

        <View className="gap-3">
          <Heading>New agent</Heading>
          <DescribeAgent onSubmit={describe} />
        </View>

        <View className="gap-5">
          <Heading>Start from a playbook</Heading>
          <PlaybookRows title="From Oren" playbooks={builtIn} onOpen={openPlaybook} />
          <PlaybookRows title="Yours" playbooks={mine} onOpen={openPlaybook} />
        </View>
      </ScrollView>
      <FloatingBar />
    </View>
  )
}

function Heading({ children }: { children: string }) {
  return <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">{children}</Text>
}

/** Before the first agent: Oren, and what an agent starts with. */
function FirstAgent() {
  return (
    <View className="items-center gap-3 px-6 py-4">
      <Mascot size={56} />
      <Text className="text-center font-display text-[22px] font-bold tracking-tight text-foreground">
        No agents yet
      </Text>
      <Text className="text-center text-[15px] leading-[22px] text-muted">
        Describe one below or pick a playbook. Each starts with {PAPER_FUNDS_LABEL} of paper money.
      </Text>
    </View>
  )
}

/** Ended agents stay out of the way until asked for. */
function EndedAgents({ count, children }: { count: number; children: ReactNode }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPressIn={haptic.tap}
        onPress={() => setOpen((value) => !value)}
        className="min-h-11 flex-row items-center gap-1.5 self-start active:opacity-60"
      >
        <Text className="text-[14px] font-medium text-muted">
          {open ? 'Hide ended' : `Ended`} <Text className="font-money tabular-nums">{count}</Text>
        </Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDown size={15} color={colors.muted} />
        </View>
      </Pressable>
      {open ? children : null}
    </>
  )
}
