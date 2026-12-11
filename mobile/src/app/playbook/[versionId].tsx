import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BadgeCheck, ChevronRight } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { ParamsEditor } from '@/components/strategies/params-editor'
import { KeyNumbers, Lines, Loading, Notice, StrategyGate, cardWarnings } from '@/components/strategies/parts'
import { TestWindowPicker } from '@/components/strategies/test-window-picker'
import { TickerStack } from '@/components/strategies/ticker-stack'
import { AGENT_NAME_MAX, PAPER_FUNDS_LABEL, agentNameError, cleanAgentName } from '@/lib/agents'
import { formatUsd } from '@/lib/format'
import { TEST_FUNDS, changePct, initialParams, limitErrors, paramErrors } from '@/lib/strategies'
import { CUSTOM_PERIOD, periodPhrase, rangeLabel, testWindowBody, type TestWindow } from '@/lib/test-window'
import { haptic } from '@/services/haptics'
import {
  useStartRun,
  useStartTest,
  useStrategies,
  useStrategyTests,
  useStrategyVersion,
} from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, StrategyTestView, StrategyVersionView } from '@/types/strategies'

export default function PlaybookScreen() {
  return (
    <StrategyGate>
      <VersionLoader />
    </StrategyGate>
  )
}

function VersionLoader() {
  const { versionId, params, assets } = useLocalSearchParams<{ versionId: string; params?: string; assets?: string }>()
  const version = useStrategyVersion(versionId)
  const strategies = useStrategies()
  if (version.isPending || strategies.isPending) return <Loading />
  if (!version.data)
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="text-center text-[15px] text-muted">{version.error?.message ?? 'Could not load'}</Text>
      </View>
    )
  return (
    <VersionPlan
      version={version.data}
      maxCostBudgetPct={strategies.data?.maxCostBudgetPct ?? 2}
      testedParams={decodeParams(params)}
      testedAssets={assets ? assets.split(',').filter(Boolean) : undefined}
    />
  )
}

/** Params carried over from a test, as JSON in the link; anything unreadable is ignored. */
function decodeParams(raw?: string): Params | null {
  if (!raw) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object') return null
    const out: Params = {}
    for (const [name, v] of Object.entries(value)) if (typeof v === 'number' || typeof v === 'string') out[name] = v
    return out
  } catch {
    return null
  }
}

function VersionPlan({
  version,
  maxCostBudgetPct,
  testedParams,
  testedAssets,
}: {
  version: StrategyVersionView
  maxCostBudgetPct: number
  testedParams: Params | null
  testedAssets?: string[]
}) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const card = version.card
  const assets = testedAssets?.length ? testedAssets : card.assets.length ? card.assets : version.defaultAssets
  const [params, setParams] = useState<Params>(() => initialParams(version.paramsSchema, testedParams))
  // The default limits follow the assets the agent trades, which a try on history may have changed.
  const [limits, setLimits] = useState<RunLimitsDoc>(() =>
    testedAssets?.length ? { ...version.defaultLimits, allowedAssets: assets } : version.defaultLimits,
  )
  const [name, setName] = useState(card.name)
  const [expanded, setExpanded] = useState(false)
  const start = useStartRun()
  const runnable = version.status !== 'draft' && version.status !== 'retired'
  const nameIssue = agentNameError(name)
  const errors = [
    ...paramErrors(version.paramsSchema, params),
    ...limitErrors(limits, maxCostBudgetPct),
    ...(nameIssue ? [nameIssue] : []),
  ]
  const warnings = cardWarnings(card, maxCostBudgetPct)
  const settingCount = Object.keys(version.paramsSchema).length

  const startAgent = () =>
    start.mutate(
      { versionId: version.id, assets, params, limits, name: cleanAgentName(name) || undefined },
      {
        onSuccess: (runId) => {
          haptic.success()
          router.replace({ pathname: '/agent/[runId]', params: { runId } })
        },
        onError: () => haptic.error(),
      },
    )

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-6 px-5 pt-2"
      contentContainerStyle={{ paddingBottom: 48 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View className="gap-3">
        <TickerStack tickers={assets} size={40} max={5} />
        <Text className="font-display text-[30px] font-bold leading-[34px] tracking-tight text-foreground">
          {card.name}
        </Text>
        {card.gatesPassed ? (
          <View className="flex-row items-center gap-1.5">
            <BadgeCheck size={16} color={colors.positive} />
            <Text className="text-[14px] font-medium text-positive">Passed its checks on prices since 2000</Text>
          </View>
        ) : null}
        <Pressable onPress={() => setExpanded((value) => !value)} accessibilityRole="button">
          <Text numberOfLines={expanded ? undefined : 3} className="text-[16px] leading-[23px] text-muted">
            {card.summary}
          </Text>
        </Pressable>
      </View>

      <View className="gap-3 rounded-[24px] border border-border bg-panel p-4">
        <Text className="text-[13px] font-semibold text-muted">Name your agent</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          maxLength={AGENT_NAME_MAX + 10}
          placeholder={card.name}
          placeholderTextColor={colors.muted}
          accessibilityLabel="Agent name"
          className="h-12 rounded-[14px] bg-panel-subtle px-3 text-[17px] font-semibold text-foreground"
        />
        {errors.length || start.error || !runnable ? (
          <Text className="text-[13px] text-negative">
            {errors[0] ??
              (start.error ? start.error.message : 'This playbook has not passed its checks, so it cannot run.')}
          </Text>
        ) : null}
        <Button disabled={!runnable || errors.length > 0} loading={start.isPending} onPress={startAgent}>
          {`Start agent with ${PAPER_FUNDS_LABEL} paper money`}
        </Button>
        <View className="my-1 h-px bg-border" />
        <TestLauncher versionId={version.id} params={params} assets={assets} disabled={errors.length > 0} />
      </View>

      {warnings.map((warning) => (
        <Notice key={warning}>
          <Text className="text-[14px] leading-[20px] text-foreground">{warning}</Text>
        </Notice>
      ))}

      <DisclosureGroup>
        <Disclosure first title="On history since 2000">
          <KeyNumbers card={card} />
        </Disclosure>
        {card.changesFromThesis.length ? (
          <Disclosure title="Changed from your idea" detail={String(card.changesFromThesis.length)}>
            <Lines items={card.changesFromThesis} />
          </Disclosure>
        ) : null}
        <Disclosure title="What it checks" detail={String(card.checks.length)}>
          <Lines items={card.checks} />
        </Disclosure>
        <Disclosure title="Settings" detail={settingCount ? String(settingCount) : 'None'}>
          <ParamsEditor schema={version.paramsSchema} value={params} onChange={setParams} />
        </Disclosure>
        <Disclosure title="Limits" detail={`Stop at −${limits.maxDrawdownPct}%`}>
          <LimitsEditor value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} />
        </Disclosure>
        <Disclosure title="Recent tries">
          <RecentTries versionId={version.id} />
        </Disclosure>
        <Disclosure title="Code" detail={`v${version.version}`}>
          <ScrollView horizontal className="rounded-[14px] bg-panel" contentContainerClassName="p-3">
            <Text selectable className="font-mono text-[12px] leading-[17px] text-foreground">
              {version.source}
            </Text>
          </ScrollView>
        </Disclosure>
      </DisclosureGroup>

      <Text className="text-[12px] leading-[17px] text-muted">
        Tries on history show how the rules behaved in the past, not what they will return.
      </Text>
    </ScrollView>
  )
}

/** Every earlier try of this playbook, newest first. */
function RecentTries({ versionId }: { versionId: string }) {
  const router = useRouter()
  const tests = useStrategyTests(versionId)
  if (!tests.data?.length) return <Text className="text-[14px] text-muted">No tries yet.</Text>
  return (
    <View className="gap-2">
      {tests.data.slice(0, 8).map((test) => (
        <TestRow
          key={test.id}
          test={test}
          onPress={() => router.push({ pathname: '/playbook/try/[testId]', params: { testId: test.id } })}
        />
      ))}
    </View>
  )
}

/** The window to try next and a button that starts it. */
function TestLauncher({
  versionId,
  params,
  assets,
  disabled,
}: {
  versionId: string
  params: Params
  assets: string[]
  disabled: boolean
}) {
  const router = useRouter()
  const start = useStartTest(versionId)
  const periods = useStrategies().data?.testPeriods
  const [picked, setPicked] = useState<TestWindow | null>(null)
  const window = picked ?? { period: periods?.defaultPeriod ?? '', from: '', to: '' }
  const range = testWindowBody(window)
  const preset = periods?.periods.find((p) => p.id === window.period)
  const open = (test: StrategyTestView) =>
    router.push({ pathname: '/playbook/try/[testId]', params: { testId: test.id } })

  const run = () => {
    if (!range) return
    start.mutate(
      { startingUsd: TEST_FUNDS.default, params, assets, ...range },
      { onSuccess: open, onError: () => haptic.error() },
    )
  }

  const label =
    window.period === CUSTOM_PERIOD
      ? range
        ? 'Try on these dates'
        : 'Pick both dates'
      : `Try on ${preset ? periodPhrase(preset) : 'recent days'}`

  return (
    <View className="gap-2.5">
      <Text className="text-[13px] font-semibold text-muted">Try on history</Text>
      {periods ? <TestWindowPicker periods={periods.periods} value={window} onChange={setPicked} /> : null}
      <Button variant="secondary" size="sm" disabled={disabled || !range} loading={start.isPending} onPress={run}>
        {label}
      </Button>
      {start.error ? <Text className="text-[13px] text-negative">{start.error.message}</Text> : null}
    </View>
  )
}

function TestRow({ test, onPress }: { test: StrategyTestView; onPress: () => void }) {
  const colors = useColors()
  const change = changePct(test.endUsd, test.startingUsd)
  const hold = changePct(test.buyAndHoldEndUsd, test.startingUsd)
  const signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`
  return (
    <Pressable
      accessibilityRole="button"
      onPressIn={haptic.tap}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-[18px] border border-border bg-panel px-4 py-3.5 active:opacity-70"
    >
      <View className="flex-1 gap-0.5">
        <Text className="text-[13px] text-muted">{rangeLabel(test.windowStart, test.windowEnd) ?? 'Latest try'}</Text>
        <Text className="font-money text-[17px] font-semibold tabular-nums text-foreground">
          {test.status === 'done'
            ? formatUsd(test.endUsd ?? undefined)
            : test.status === 'running'
              ? 'Trying…'
              : 'Did not finish'}
        </Text>
      </View>
      {change !== null ? (
        <View className="items-end gap-0.5">
          <Text
            className={
              change >= 0
                ? 'font-money text-[15px] font-semibold text-positive'
                : 'font-money text-[15px] font-semibold text-negative'
            }
          >
            {signed(change)}
          </Text>
          {hold !== null ? <Text className="text-[12px] text-muted">Hold {signed(hold)}</Text> : null}
        </View>
      ) : null}
      <ChevronRight size={16} color={colors.muted} />
    </Pressable>
  )
}
