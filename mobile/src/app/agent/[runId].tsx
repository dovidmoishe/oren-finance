import { useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Check as CheckIcon, X } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { StockLogo } from '@/components/ui/stock-logo'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { ParamsEditor } from '@/components/strategies/params-editor'
import { KeyNumbers, Lines, Loading, Metric, Notice, StrategyGate } from '@/components/strategies/parts'
import { TickerStack } from '@/components/strategies/ticker-stack'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { formatCompactUsd, formatUsd } from '@/lib/format'
import {
  RUN_STATUS_LABEL,
  changePct,
  checkReading,
  costsLastYear,
  initialParams,
  limitErrors,
  microUsd,
  paramErrors,
} from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useTickerLogos } from '@/store/stock-queries'
import { useRunChange, useStrategies, useStrategyRun } from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, RunStatus, StrategyRunView } from '@/types/strategies'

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
      contentContainerClassName="gap-6 px-5 pb-14 pt-2"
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
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

const DOT: Record<RunStatus, string> = { running: 'bg-positive', held: 'bg-warning', ended: 'bg-muted' }

function RunBody({ run, maxCostBudgetPct }: { run: StrategyRunView; maxCostBudgetPct: number }) {
  const book = run.book
  const value = book?.lastMarkUsd ?? undefined
  const change = changePct(book?.lastMarkUsd, book?.startingUsd)
  const costs = costsLastYear(book)

  return (
    <>
      <View className="gap-3">
        <TickerStack tickers={run.assets} size={36} max={5} />
        <View className="gap-1">
          <Text className="font-display text-[24px] font-bold leading-[28px] tracking-tight text-foreground">
            {run.card.name}
          </Text>
          <View className="flex-row items-center gap-1.5">
            <View className={cn('size-1.5 rounded-full', DOT[run.status])} />
            <Text className="text-[14px] text-muted">
              {RUN_STATUS_LABEL[run.status]} on paper · since {day(run.createdAt)}
            </Text>
          </View>
        </View>
        <View>
          <Money value={value} className="text-[46px] font-semibold leading-[52px]" />
          {change !== null ? <ChangeText value={change} className="text-[16px]" /> : null}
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

      <View className="flex-row gap-2">
        <Metric label="Cash" value={formatCompactUsd(book ? microUsd(book.cashUsdcRaw) : undefined)} />
        <Metric label="Costs" value={formatUsd(costs)} note="12 months" />
        <Metric label="Next step" value={run.status === 'ended' || !run.nextAt ? '—' : day(run.nextAt)} />
      </View>

      <Holding run={run} />
      <Latest run={run} />
      <Manage run={run} maxCostBudgetPct={maxCostBudgetPct} />
    </>
  )
}

/** Where the last decision wants the money, largest first, with each stock's logo. */
function Holding({ run }: { run: StrategyRunView }) {
  const targets = Object.entries(run.decision?.targets ?? {})
    .filter(([, weight]) => weight > 0.0005)
    .sort(([, a], [, b]) => b - a)
  const logos = useTickerLogos(targets.map(([asset]) => asset))
  const cash = Math.max(0, 1 - targets.reduce((sum, [, weight]) => sum + weight, 0))

  return (
    <View className="gap-1">
      <Text className="mb-1 font-display text-[20px] font-bold tracking-tight text-foreground">Target mix</Text>
      {targets.length ? (
        targets.map(([asset, weight]) => (
          <View key={asset} className="flex-row items-center gap-3 py-2">
            <StockLogo ticker={asset} uri={logos[asset]} size={32} />
            <Text className="w-16 text-[16px] font-semibold text-foreground">{asset}</Text>
            <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-default">
              <View className="h-full rounded-full bg-brand" style={{ width: `${Math.round(weight * 100)}%` }} />
            </View>
            <Text className="w-11 text-right font-money text-[15px] tabular-nums text-foreground">
              {Math.round(weight * 100)}%
            </Text>
          </View>
        ))
      ) : (
        <Text className="text-[15px] text-muted">All in cash.</Text>
      )}
      {targets.length && cash > 0.005 ? (
        <Text className="pt-1 text-[14px] text-muted">{Math.round(cash * 100)}% in cash</Text>
      ) : null}
    </View>
  )
}

/** The last few things the run did, each with the rule behind it. */
function Latest({ run }: { run: StrategyRunView }) {
  const events = run.events.filter((e) => e.type !== 'summary')
  const shown = events.slice(0, 3)
  if (!shown.length) return null
  return (
    <View className="gap-1">
      <Text className="mb-1 font-display text-[20px] font-bold tracking-tight text-foreground">Latest</Text>
      {shown.map((event) => (
        <EventRow key={event.id} at={event.at} text={event.explanation} />
      ))}
    </View>
  )
}

/** One thing the run did. Decisions explain every check, so they open to full length on a tap. */
function EventRow({ at, text }: { at: string; text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((value) => !value)}
      className="gap-0.5 py-2 active:opacity-70"
    >
      <Text className="text-[12px] text-muted">{when(at)}</Text>
      <Text numberOfLines={open ? undefined : 3} className="text-[15px] leading-[21px] text-foreground">
        {text}
      </Text>
    </Pressable>
  )
}

/** Everything that changes or explains the run, folded until it is wanted. */
function Manage({ run, maxCostBudgetPct }: { run: StrategyRunView; maxCostBudgetPct: number }) {
  const colors = useColors()
  const change = useRunChange(run.id)
  const [params, setParams] = useState<Params>(() => initialParams(run.paramsSchema, run.params))
  const [limits, setLimits] = useState<RunLimitsDoc>(run.limits)
  const ended = run.status === 'ended'
  const busy = change.action.isPending || change.params.isPending || change.limits.isPending
  const failed = change.action.error ?? change.params.error ?? change.limits.error
  const done = { onSuccess: () => haptic.success(), onError: () => haptic.error() }
  const paramIssues = paramErrors(run.paramsSchema, params)
  const limitIssues = limitErrors(limits, maxCostBudgetPct)
  const checks = run.decision?.checks ?? []
  const met = checks.filter((c) => c.pass).length

  const confirmEnd = () =>
    Alert.alert('End this run?', 'It stops for good; its history stays.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'End run', style: 'destructive', onPress: () => change.action.mutate('end', done) },
    ])

  return (
    <View className="gap-3">
      <DisclosureGroup>
        <Disclosure first title="Checks" detail={checks.length ? `${met} of ${checks.length} met` : '—'}>
          {checks.length ? (
            checks.map((check) => {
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
                    {reading ? <Text className="text-[13px] text-muted">{reading}</Text> : null}
                  </View>
                </View>
              )
            })
          ) : (
            <Text className="text-[15px] text-muted">It decides once each trading day.</Text>
          )}
        </Disclosure>
        <Disclosure title="All activity" detail={String(run.events.length)}>
          {run.events.map((event) => (
            <EventRow key={event.id} at={event.at} text={event.explanation} />
          ))}
        </Disclosure>
        <Disclosure title="The rules">
          <Text className="text-[15px] leading-[22px] text-foreground">{run.card.summary}</Text>
          <KeyNumbers card={run.card} />
        </Disclosure>
        {ended ? null : (
          <Disclosure title="Settings" detail={String(Object.keys(run.paramsSchema).length)}>
            <ParamsEditor schema={run.paramsSchema} value={params} onChange={setParams} disabled={busy} />
            {paramIssues.length ? <Text className="text-[13px] text-negative">{paramIssues[0]}</Text> : null}
            <Button
              size="sm"
              disabled={paramIssues.length > 0}
              loading={change.params.isPending}
              onPress={() => change.params.mutate(params, done)}
            >
              Save settings
            </Button>
          </Disclosure>
        )}
        {ended ? (
          <Disclosure title="Limits">
            <Lines items={run.limitLines} />
          </Disclosure>
        ) : (
          <Disclosure title="Limits" detail={`Stop at −${run.limits.maxDrawdownPct}%`}>
            <LimitsEditor value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} disabled={busy} />
            {limitIssues.length ? <Text className="text-[13px] text-negative">{limitIssues[0]}</Text> : null}
            <Button
              size="sm"
              disabled={limitIssues.length > 0}
              loading={change.limits.isPending}
              onPress={() => change.limits.mutate(limits, done)}
            >
              Approve these limits
            </Button>
          </Disclosure>
        )}
      </DisclosureGroup>

      {failed ? <Text className="text-[13px] text-negative">That did not work: {failed.message}</Text> : null}
      {ended ? null : (
        <View className="flex-row gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={busy}
            onPress={() => change.action.mutate(run.status === 'held' ? 'resume' : 'pause', done)}
          >
            {run.status === 'held' ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="ghost" className="flex-1" disabled={busy} onPress={confirmEnd}>
            End run
          </Button>
        </View>
      )}
    </View>
  )
}
