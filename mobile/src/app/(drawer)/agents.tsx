import { Fragment, useState, type ReactNode } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { ChevronDown, Plus } from 'lucide-react-native'
import { useRouter } from 'expo-router'
import { AgentRow } from '@/components/agents/agent-row'
import { DescribeAgent } from '@/components/agents/describe-agent'
import { NeedsYouStrip } from '@/components/agents/needs-you-strip'
import { PlaybookRows } from '@/components/agents/playbook-rows'
import { Loading, StrategyGate } from '@/components/strategies/parts'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { Mascot } from '@/components/ui/mascot'
import { Sheet } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useAskAgent, useDescribeAgent } from '@/hooks/use-agent-chat'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { PAPER_FUNDS_LABEL, rosterSummary, splitAgents } from '@/lib/agents'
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

/**
 * The agents home: what needs the user first, then the roster of agents with their paper value and
 * last action, then playbooks. A new agent starts from the floating bar, or inline before the first.
 */
function AgentsHome() {
  const strategies = useStrategies()
  const runs = useStrategyRuns()
  const pull = usePullRefresh(() => Promise.all([strategies.refetch(), runs.refetch()]))
  const router = useRouter()
  const ask = useAskAgent()
  const describe = useDescribeAgent()
  const space = useFloatingBarSpace()
  const [composing, setComposing] = useState(false)

  if (strategies.isPending || runs.isPending) return <Loading />

  const list = strategies.data?.strategies ?? []
  const builtIn = list.filter((s) => s.authorKind === 'oren')
  const mine = list.filter((s) => s.authorKind !== 'oren')
  const { active, ended } = splitAgents(runs.data ?? [])
  const none = active.length === 0 && ended.length === 0
  const waiting = active.filter((r) => r.openFindings > 0)
  const error = strategies.error ?? runs.error
  const openAgent = (runId: string) => router.push({ pathname: '/agent/[runId]', params: { runId } })
  const openPlaybook = (versionId: string) => router.push({ pathname: '/playbook/[versionId]', params: { versionId } })
  const rows = (group: StrategyRunSummary[]) =>
    group.map((run, index) => (
      <Fragment key={run.id}>
        {index > 0 ? <View className="ml-[62px] h-px bg-border" /> : null}
        <AgentRow
          run={run}
          index={index}
          onOpen={() => openAgent(run.id)}
          onAsk={() => ask({ id: run.id, name: run.name })}
        />
      </Fragment>
    ))

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="gap-10 px-5 pt-3"
        contentContainerStyle={{ paddingBottom: space }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl {...pull} />}
      >
        {error ? <Text className="text-[14px] text-negative">{error.message}</Text> : null}

        {none ? (
          <FirstAgent onDescribe={describe} />
        ) : (
          <>
            <View className="gap-1.5">
              <Text className="font-display text-[30px] font-bold leading-[34px] tracking-tight text-foreground">
                {rosterSummary(active) ?? 'None working'}
              </Text>
              <Text className="text-[15px] text-muted">Paper money, by rules you approve.</Text>
            </View>

            <NeedsYouStrip runs={waiting} onOpen={openAgent} />

            <View>
              {rows(active)}
              {ended.length ? <EndedAgents count={ended.length}>{rows(ended)}</EndedAgents> : null}
            </View>
          </>
        )}

        <View className="gap-4">
          <Heading>Start from a playbook</Heading>
          <PlaybookRows title="From Oren" playbooks={builtIn} onOpen={openPlaybook} />
          <PlaybookRows title="Yours" playbooks={mine} onOpen={openPlaybook} />
        </View>
      </ScrollView>

      <FloatingBar actions={none ? [] : [{ label: 'New agent', icon: Plus, onPress: () => setComposing(true) }]} />

      <Sheet open={composing} onClose={() => setComposing(false)}>
        <View className="gap-4 pb-2">
          <View className="gap-1">
            <Heading>New agent</Heading>
            <Text className="text-[15px] leading-[21px] text-muted">
              Say what it should hold and when. It starts with {PAPER_FUNDS_LABEL} of paper money.
            </Text>
          </View>
          <DescribeAgent
            autoFocus
            onSubmit={(text) => {
              setComposing(false)
              describe(text)
            }}
          />
        </View>
      </Sheet>
    </View>
  )
}

function Heading({ children }: { children: string }) {
  return <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">{children}</Text>
}

/** Before the first agent: Oren, what an agent is, and the box to describe one. */
function FirstAgent({ onDescribe }: { onDescribe: (text: string) => void }) {
  return (
    <View className="gap-6">
      <View className="gap-3">
        <Mascot size={52} />
        <Text className="font-display text-[30px] font-bold leading-[34px] tracking-tight text-foreground">
          Your first agent
        </Text>
        <Text className="text-[15px] leading-[22px] text-muted">
          Describe what it should hold and when. Oren writes the rules, you approve them, and it trades{' '}
          {PAPER_FUNDS_LABEL} of paper money by them.
        </Text>
      </View>
      <DescribeAgent onSubmit={onDescribe} />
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
        className="mt-2 min-h-11 flex-row items-center gap-1.5 self-start active:opacity-60"
      >
        <Text className="text-[14px] font-medium text-muted">
          {open ? 'Hide ended' : 'Ended'} <Text className="font-money tabular-nums">{count}</Text>
        </Text>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <ChevronDown size={15} color={colors.muted} />
        </View>
      </Pressable>
      {open ? children : null}
    </>
  )
}
