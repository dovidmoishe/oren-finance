import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronRight, Code } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { NumberField } from '@/components/strategies/number-field'
import { ParamsEditor } from '@/components/strategies/params-editor'
import { Loading, Notice, Pill, RulesCardView, Section, StrategyGate } from '@/components/strategies/parts'
import { formatUsd, relativeTime } from '@/lib/format'
import {
  TEST_FUNDS,
  TEST_STATUS_LABEL,
  VERSION_STATUS_LABEL,
  initialParams,
  limitErrors,
  paramErrors,
} from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import {
  useStartRun,
  useStartTest,
  useStrategies,
  useStrategyTests,
  useStrategyVersion,
} from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, StrategyVersionView } from '@/types/strategies'

/** Paper money a run starts with, as on the web. */
const PAPER_STARTING_USD = 10_000

export default function StrategyVersionScreen() {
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
  const assets = testedAssets?.length
    ? testedAssets
    : version.card.assets.length
      ? version.card.assets
      : version.defaultAssets
  const [params, setParams] = useState<Params>(() => initialParams(version.paramsSchema, testedParams))
  // The default limits follow the assets the run trades, which a test may have changed.
  const [limits, setLimits] = useState<RunLimitsDoc>(() =>
    testedAssets?.length ? { ...version.defaultLimits, allowedAssets: assets } : version.defaultLimits,
  )
  const start = useStartRun()
  const runnable = version.status !== 'draft' && version.status !== 'retired'
  const errors = [...paramErrors(version.paramsSchema, params), ...limitErrors(limits, maxCostBudgetPct)]

  const startRun = () => {
    start.mutate(
      { versionId: version.id, assets, params, limits },
      {
        onSuccess: (runId) => {
          haptic.success()
          router.replace({ pathname: '/strategy/run/[runId]', params: { runId } })
        },
        onError: () => haptic.error(),
      },
    )
  }

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: 140 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <View className="gap-2">
          <Text className="font-display text-[28px] font-bold leading-[32px] tracking-tight text-foreground">
            {version.card.name}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            <Pill tone={runnable ? 'positive' : 'neutral'}>{VERSION_STATUS_LABEL[version.status]}</Pill>
            <Pill>{assets.join(' · ')}</Pill>
            <Pill>{`Version ${version.version}`}</Pill>
          </View>
        </View>

        <RulesCardView card={version.card} maxCostBudgetPct={maxCostBudgetPct} />

        <Section title="Settings" aside="Only within the ranges the strategy allows">
          <ParamsEditor schema={version.paramsSchema} value={params} onChange={setParams} />
        </Section>

        <Section title="Your limits" aside="Oren enforces these, not the strategy">
          <LimitsEditor value={limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setLimits} />
        </Section>

        <TestLauncher versionId={version.id} params={params} assets={assets} disabled={errors.length > 0} />

        <CodeSection source={version.source} version={version.version} />
      </ScrollView>

      <View
        className="absolute inset-x-0 bottom-0 gap-2 border-t border-border bg-background px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        {errors.length ? (
          <Text className="text-[13px] text-negative">{errors[0]}</Text>
        ) : start.error ? (
          <Text className="text-[13px] text-negative">Could not start the run: {start.error.message}</Text>
        ) : !runnable ? (
          <Text className="text-[13px] text-muted">This version has not passed the checks, so it cannot run.</Text>
        ) : (
          <Text className="text-[13px] text-muted">
            Paper runs use real quotes and never touch your wallet. They decide once each trading day.
          </Text>
        )}
        <Button disabled={!runnable || errors.length > 0} loading={start.isPending} onPress={startRun}>
          {`Start on ${formatUsd(PAPER_STARTING_USD).replace('.00', '')} of paper money`}
        </Button>
      </View>
    </View>
  )
}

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
  const colors = useColors()
  const [funds, setFunds] = useState<number>(TEST_FUNDS.default)
  const tests = useStrategyTests(versionId)
  const start = useStartTest(versionId)
  const fundsOk = funds >= TEST_FUNDS.min && funds <= TEST_FUNDS.max

  const run = () =>
    start.mutate(
      { startingUsd: funds, params, assets },
      {
        onSuccess: (test) => router.push({ pathname: '/strategy/test/[testId]', params: { testId: test.id } }),
        onError: () => haptic.error(),
      },
    )

  return (
    <Section
      title="Test on the last 2 weeks"
      aside="Replays these settings on the last 10 market days with paper money. A test on past data is not a prediction."
    >
      <NumberField
        label="Starting paper money"
        value={funds}
        min={TEST_FUNDS.min}
        max={TEST_FUNDS.max}
        step={1_000}
        unit="USD"
        onChange={setFunds}
      />
      {start.error ? (
        <Notice tone="negative">
          <Text className="text-[14px] text-foreground">{start.error.message}</Text>
        </Notice>
      ) : null}
      <Button variant="secondary" disabled={disabled || !fundsOk} loading={start.isPending} onPress={run}>
        Test on the last 2 weeks
      </Button>
      <Text className="text-[12px] text-muted">Up to 10 tests a day. Nothing touches your wallet.</Text>

      {tests.data?.length ? (
        <View className="gap-0.5 pt-1">
          <Text className="text-[13px] font-semibold uppercase tracking-wider text-muted">Recent tests</Text>
          {tests.data.slice(0, 5).map((test) => (
            <Pressable
              key={test.id}
              accessibilityRole="button"
              onPressIn={haptic.tap}
              onPress={() => router.push({ pathname: '/strategy/test/[testId]', params: { testId: test.id } })}
              className="-mx-2 flex-row items-center gap-3 rounded-[12px] px-2 py-2.5 active:bg-default"
            >
              <View className="flex-1">
                <Text className="font-money text-[15px] font-semibold tabular-nums text-foreground">
                  {test.endUsd !== null ? formatUsd(test.endUsd) : TEST_STATUS_LABEL[test.status]}
                </Text>
                <Text className="text-[13px] text-muted">
                  {test.buyAndHoldEndUsd !== null ? `Holding: ${formatUsd(test.buyAndHoldEndUsd)} · ` : ''}
                  {relativeTime(test.createdAt)} ago
                </Text>
              </View>
              <ChevronRight size={16} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </Section>
  )
}

function CodeSection({ source, version }: { source: string; version: number }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  return (
    <View className="gap-3 rounded-[22px] bg-panel-subtle p-4">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPressIn={haptic.tap}
        onPress={() => setOpen((value) => !value)}
        className="flex-row items-center gap-2.5"
      >
        <Code size={17} color={colors.foreground} />
        <Text className="flex-1 font-display text-[17px] font-bold tracking-tight text-foreground">The code</Text>
        <Text className="text-[14px] font-medium text-link">{open ? 'Hide' : 'Show'}</Text>
      </Pressable>
      <Text className="text-[13px] leading-[18px] text-muted">
        Version {version}. This exact code is what was checked, and what runs. It never changes; edits become new
        versions.
      </Text>
      {open ? (
        <ScrollView horizontal className="rounded-[14px] bg-panel" contentContainerClassName="p-3">
          <Text selectable className="font-mono text-[12px] leading-[17px] text-foreground">
            {source}
          </Text>
        </ScrollView>
      ) : null}
    </View>
  )
}
