import { useState } from 'react'
import { Alert, RefreshControl, ScrollView, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Check as CheckIcon, X } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { ParamsEditor } from '@/components/strategies/params-editor'
import {
  Loading,
  Notice,
  Pill,
  RulesCardView,
  RunStatusPill,
  Section,
  StatRow,
  StrategyGate,
} from '@/components/strategies/parts'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { formatUsd } from '@/lib/format'
import {
  EVENT_LABEL,
  changePct,
  checkReading,
  costsLastYear,
  describeTargets,
  initialParams,
  limitErrors,
  microUsd,
  paramErrors,
} from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useRunChange, useStrategies, useStrategyRun } from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, StrategyRunView } from '@/types/strategies'

export default function StrategyRunScreen() {
  return (
    <StrategyGate>
      <RunLoader />
    </StrategyGate>
  )
}

function RunLoader() {
  const { runId } = useLocalSearchParams<{ runId: string }>()
  const run = useStrategyRun(runId)
  const strategies = useStrategies()
  const pull = usePullRefresh(run.refetch)
  if (run.isPending) return <Loading />
  if (!run.data)
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="text-center text-[15px] text-muted">{run.error?.message ?? 'Could not load'}</Text>
      </View>
    )
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-5 px-5 pb-14 pt-4"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl {...pull} />}
    >
      <RunBody run={run.data} maxCostBudgetPct={strategies.data?.maxCostBudgetPct ?? 2} />
    </ScrollView>
  )
}

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : '—'

function RunBody({ run, maxCostBudgetPct }: { run: StrategyRunView; maxCostBudgetPct: number }) {
  const book = run.book
  const value = book?.lastMarkUsd ?? undefined
  const change = changePct(book?.lastMarkUsd, book?.startingUsd)
  const holding = book ? Object.keys(book.positions).filter((asset) => book.positions[asset].quantityRaw !== '0') : []
  const costs = costsLastYear(book)
  const budget = value !== undefined ? (value * run.limits.maxCostPctPerYear) / 100 : undefined

  return (
    <>
      <View className="gap-2">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <RunStatusPill status={run.status} />
          <Pill tone="brand">Paper</Pill>
          <Pill>{run.assets.join(' · ')}</Pill>
        </View>
        <Text className="font-display text-[26px] font-bold leading-[30px] tracking-tight text-foreground">
          {run.card.name}
        </Text>
        <Money value={value} className="text-[44px] font-semibold leading-[50px]" />
        <View className="flex-row items-center gap-1.5">
          {change !== null ? <ChangeText value={change} className="text-[15px]" /> : null}
          <Text className="text-[15px] text-muted">
            from {formatUsd(book?.startingUsd)} · started {when(run.createdAt)}
          </Text>
        </View>
      </View>

      {run.holdReasons.length ? (
        <Notice>
          {run.holdReasons.map((reason) => (
            <Text key={reason} className="text-[14px] leading-[20px] text-foreground">
              {reason}
            </Text>
          ))}
        </Notice>
      ) : null}

      <Actions run={run} maxCostBudgetPct={maxCostBudgetPct} />

      <View className="rounded-[22px] bg-panel-subtle px-4 py-3">
        <StatRow label="Cash" value={formatUsd(book ? microUsd(book.cashUsdcRaw) : undefined)} />
        <StatRow label="Peak" value={formatUsd(book?.peakUsd)} />
        <StatRow label="Trading costs, 12 months" value={`${formatUsd(costs)} of ${formatUsd(budget)}`} />
        <StatRow label="Next step" value={run.status === 'ended' ? '—' : when(run.nextAt)} />
        <Text className="pt-1 text-[14px] text-muted">
          {holding.length ? `Holding ${holding.join(', ')}.` : 'All in cash.'}
        </Text>
      </View>

      <Decision run={run} />
      <Activity run={run} />

      <Section title="Limits">
        {run.limitLines.map((line) => (
          <Text key={line} className="text-[15px] leading-[21px] text-foreground">
            {line}
          </Text>
        ))}
      </Section>

      <RulesCardView card={run.card} maxCostBudgetPct={maxCostBudgetPct} />
    </>
  )
}

/** Pause, resume, change settings or limits, or end. Changes apply from the next decision. */
function Actions({ run, maxCostBudgetPct }: { run: StrategyRunView; maxCostBudgetPct: number }) {
  const change = useRunChange(run.id)
  const [editing, setEditing] = useState<'params' | 'limits' | null>(null)
  const [params, setParams] = useState<Params>(() => initialParams(run.paramsSchema, run.params))
  const [limits, setLimits] = useState<RunLimitsDoc>(run.limits)
  if (run.status === 'ended') return null

  const limitStop = run.holdReasons.length > 0 && run.status === 'held'
  const busy = change.action.isPending || change.params.isPending || change.limits.isPending
  const failed = change.action.error ?? change.params.error ?? change.limits.error
  const done = { onSuccess: () => haptic.success(), onError: () => haptic.error() }
  const saved = {
    onSuccess: () => {
      haptic.success()
      setEditing(null)
    },
    onError: () => haptic.error(),
  }

  const confirmEnd = () =>
    Alert.alert('End this run?', 'It stops for good; its history stays.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'End run', style: 'destructive', onPress: () => change.action.mutate('end', done) },
    ])

  const paramIssues = paramErrors(run.paramsSchema, params)
  const limitIssues = limitErrors(limits, maxCostBudgetPct)

  return (
    <View className="gap-3">
      <View className="flex-row gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          disabled={busy}
          onPress={() => change.action.mutate(run.status === 'held' ? 'resume' : 'pause', done)}
        >
          {run.status === 'held' ? 'Resume' : 'Pause'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          onPress={() => setEditing(editing === 'params' ? null : 'params')}
        >
          Settings
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          onPress={() => setEditing(editing === 'limits' ? null : 'limits')}
        >
          {limitStop ? 'New limits' : 'Limits'}
        </Button>
      </View>

      {editing === 'params' ? (
        <Section title="Change settings" aside="New settings apply from the next decision.">
          <ParamsEditor schema={run.paramsSchema} value={params} onChange={setParams} disabled={busy} />
          {paramIssues.length ? <Text className="text-[13px] text-negative">{paramIssues[0]}</Text> : null}
          <Button
            disabled={paramIssues.length > 0}
            loading={change.params.isPending}
            onPress={() => change.params.mutate(params, saved)}
          >
            Save settings
          </Button>
        </Section>
      ) : null}

      {editing === 'limits' ? (
        <Section
          title="Change limits"
          aside="Approving new limits lifts a limit stop. If they are still broken, the run stops again at its next step."
        >
          <LimitsEditor value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} disabled={busy} />
          {limitIssues.length ? <Text className="text-[13px] text-negative">{limitIssues[0]}</Text> : null}
          <Button
            disabled={limitIssues.length > 0}
            loading={change.limits.isPending}
            onPress={() => change.limits.mutate(limits, saved)}
          >
            Approve these limits
          </Button>
        </Section>
      ) : null}

      {failed ? <Text className="text-[13px] text-negative">That did not work: {failed.message}</Text> : null}
      <Button size="sm" variant="ghost" disabled={busy} onPress={confirmEnd}>
        End run
      </Button>
    </View>
  )
}

function Decision({ run }: { run: StrategyRunView }) {
  const colors = useColors()
  const decision = run.decision
  return (
    <Section title="Latest decision" aside={decision ? when(decision.at) : undefined}>
      {decision ? (
        <>
          <Text className="text-[15px] text-foreground">
            {describeTargets(decision.targets) ? `Targets ${describeTargets(decision.targets)}.` : 'Targets all cash.'}
          </Text>
          {decision.checks.map((check) => {
            const reading = checkReading(check)
            return (
              <View key={check.id} className="flex-row items-start gap-2.5">
                <View
                  className={cn(
                    'mt-0.5 size-5 items-center justify-center rounded-full',
                    check.pass ? 'bg-positive-soft' : 'bg-default',
                  )}
                >
                  {check.pass ? (
                    <CheckIcon size={12} color={colors.positive} strokeWidth={3} />
                  ) : (
                    <X size={12} color={colors.muted} strokeWidth={3} />
                  )}
                </View>
                <View className="flex-1">
                  <Text className="text-[15px] text-foreground">{check.label}</Text>
                  <Text className="text-[13px] text-muted">
                    {check.pass ? 'Met' : 'Not met'}
                    {reading ? ` · ${reading}` : ''}
                  </Text>
                </View>
              </View>
            )
          })}
        </>
      ) : (
        <Text className="text-[15px] text-muted">It decides once each trading day, during market hours.</Text>
      )}
    </Section>
  )
}

function Activity({ run }: { run: StrategyRunView }) {
  return (
    <View className="gap-2">
      <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">What happened</Text>
      {run.events.length ? (
        run.events.map((event) => (
          <View key={event.id} className="gap-1.5 border-b border-border py-3">
            <View className="flex-row items-center justify-between">
              <Pill
                tone={
                  event.type === 'fill'
                    ? 'positive'
                    : event.type === 'hold' || event.type === 'skip'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {EVENT_LABEL[event.type]}
              </Pill>
              <Text className="text-[12px] text-muted">{when(event.at)}</Text>
            </View>
            <Text className="text-[15px] leading-[21px] text-foreground">{event.explanation}</Text>
          </View>
        ))
      ) : (
        <Text className="text-[15px] text-muted">Nothing yet.</Text>
      )}
    </View>
  )
}
