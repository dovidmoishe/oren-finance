import { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { Lines, Loading, Metric, Notice, StrategyGate } from '@/components/strategies/parts'
import { StockLogo } from '@/components/ui/stock-logo'
import { haptic } from '@/services/haptics'
import { useTickerLogos } from '@/store/stock-queries'
import { TestChart } from '@/components/strategies/test-chart'
import { formatUsd } from '@/lib/format'
import { rangeLabel } from '@/lib/test-window'
import { changePct } from '@/lib/strategies'
import { useStrategyTest } from '@/store/strategies-queries'
import type { StrategyTestResult, StrategyTestView, TestDay, TestPlayKind } from '@/types/strategies'

export default function StrategyTestScreen() {
  return (
    <StrategyGate>
      <TestLoader />
    </StrategyGate>
  )
}

function TestLoader() {
  const { testId } = useLocalSearchParams<{ testId: string }>()
  const test = useStrategyTest(testId)
  if (test.isPending) return <Loading />
  if (!test.data)
    return (
      <View className="flex-1 items-center justify-center bg-background px-8">
        <Text className="text-center text-[15px] text-muted">{test.error?.message ?? 'Could not load'}</Text>
      </View>
    )
  return <TestView test={test.data} />
}

/** "Testing Nov 24 – Dec 5, 2026…" once the server has fixed the window. */
const testingLine = (test: StrategyTestView) => {
  const range = rangeLabel(test.windowStart, test.windowEnd)
  return range ? `Testing ${range}…` : 'Testing…'
}

function TestView({ test }: { test: StrategyTestView }) {
  const colors = useColors()
  if (test.status === 'running')
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-background px-10">
        <ActivityIndicator color={colors.brand} />
        <Text className="text-center font-display text-[20px] font-bold tracking-tight text-foreground">
          {testingLine(test)}
        </Text>
        <Text className="text-center text-[15px] text-muted">
          Fetching prices and replaying each market day. This usually takes a few seconds.
        </Text>
      </View>
    )
  if (test.status === 'failed' || !test.result)
    return (
      <View className="flex-1 bg-background p-5">
        <Notice tone="negative">
          <Text className="text-[15px] font-semibold text-foreground">The test did not finish</Text>
          {test.error ? <Text className="text-[14px] text-foreground">{test.error}</Text> : null}
        </Notice>
      </View>
    )
  return <TestResult test={test} result={test.result} />
}

function TestResult({ test, result }: { test: StrategyTestView; result: StrategyTestResult }) {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const change = changePct(result.endUsd, result.startingUsd)
  const holdChange = changePct(result.buyAndHoldEndUsd, result.startingUsd)

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-5 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
      >
        <View className="gap-1">
          <Text className="text-[14px] text-muted">
            {sessionDate(result.window.from)} – {sessionDate(result.window.to)} · {result.window.sessions} days
          </Text>
          <Money value={result.endUsd} className="text-[46px] font-semibold leading-[52px]" />
          <View className="flex-row items-center gap-2">
            {change !== null ? <ChangeText value={change} className="text-[16px]" /> : null}
            {holdChange !== null ? (
              <Text className="text-[15px] text-muted">
                vs hold {holdChange >= 0 ? '+' : '−'}
                {Math.abs(holdChange).toFixed(2)}%
              </Text>
            ) : null}
          </View>
        </View>

        <View className="rounded-[24px] border border-border bg-panel p-4">
          <TestChart result={result} />
        </View>

        <View className="flex-row gap-2">
          <Metric label="Trades" value={String(result.fills)} />
          <Metric label="Skipped" value={String(result.skips)} />
          <Metric label="Costs" value={formatUsd(result.costUsd)} />
        </View>

        {result.stop ? (
          <Notice>
            <Text className="text-[14px] text-foreground">
              A limit stopped it on {sessionDate(result.stop.session)}: {result.stop.cause}
            </Text>
          </Notice>
        ) : null}

        {test.summary ? <Summary text={test.summary} /> : null}

        <View className="gap-1">
          <Text className="mb-1 font-display text-[20px] font-bold tracking-tight text-foreground">Day by day</Text>
          {result.days.map((day, index) => (
            <DayRow key={day.session} day={day} first={index === 0} />
          ))}
        </View>

        {result.warnings.length ? (
          <DisclosureGroup>
            <Disclosure first title="Notes" detail={String(result.warnings.length)}>
              <Lines items={result.warnings} />
            </Disclosure>
          </DisclosureGroup>
        ) : null}
        <Text className="text-[12px] leading-[17px] text-muted">A test on past prices. It is not a prediction.</Text>
      </ScrollView>

      <View
        className="absolute inset-x-0 bottom-0 border-t border-border bg-background px-5 pt-3"
        style={{ paddingBottom: insets.bottom + 10 }}
      >
        <Button
          onPress={() =>
            router.replace({
              pathname: '/strategy/[versionId]',
              params: {
                versionId: test.versionId,
                params: JSON.stringify(test.params),
                assets: test.assets.join(','),
              },
            })
          }
        >
          Start on paper with these settings
        </Button>
      </View>
    </View>
  )
}

/** An NYSE session date (YYYY-MM-DD) as "Mon, Nov 24", read in UTC so it never shifts a day. */
const sessionDate = (session: string, weekday = false) =>
  new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: weekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

/** The summary in a few lines, the rest a tap away. */
function Summary({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Pressable accessibilityRole="button" onPress={() => setOpen((value) => !value)} className="gap-1">
      <Text numberOfLines={open ? undefined : 4} className="text-[15px] leading-[22px] text-foreground">
        {text}
      </Text>
      {open ? null : <Text className="text-[14px] font-medium text-link">More</Text>}
    </Pressable>
  )
}

const VERB: Record<TestPlayKind, string> = {
  buy: 'Bought',
  sell: 'Sold',
  skip: 'Skipped',
  hold: 'Held',
  error: 'Error',
}

/** One market day: what it bought or sold, by logo. Tap for the rule behind each play. */
function DayRow({ day, first }: { day: TestDay; first: boolean }) {
  const [open, setOpen] = useState(false)
  const plays = day.plays.filter((p) => p.kind !== 'hold')
  const logos = useTickerLogos([...new Set(plays.flatMap((p) => (p.asset ? [p.asset] : [])))])
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPressIn={haptic.tap}
      onPress={() => setOpen((value) => !value)}
      className={cn('gap-2.5 py-3 active:opacity-70', !first && 'border-t border-border')}
    >
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[15px] font-semibold text-foreground">{sessionDate(day.session, true)}</Text>
        <Text className="font-money text-[15px] tabular-nums text-foreground">{formatUsd(day.equityUsd)}</Text>
      </View>
      {plays.length ? (
        <View className="flex-row flex-wrap gap-2">
          {plays.map((play, index) => (
            <View key={index} className="flex-row items-center gap-1.5 rounded-full bg-panel-subtle py-1 pl-1 pr-2.5">
              {play.asset ? <StockLogo ticker={play.asset} uri={logos[play.asset]} size={20} /> : null}
              <Text
                className={cn(
                  'text-[13px] font-semibold',
                  play.kind === 'buy'
                    ? 'text-positive'
                    : play.kind === 'sell' || play.kind === 'error'
                      ? 'text-negative'
                      : 'text-warning',
                )}
              >
                {VERB[play.kind]}
              </Text>
              {play.asset ? <Text className="text-[13px] text-foreground">{play.asset}</Text> : null}
            </View>
          ))}
        </View>
      ) : (
        <Text className="text-[14px] text-muted">No trades</Text>
      )}
      {open
        ? day.plays.map((play, index) => (
            <Text key={index} className="text-[14px] leading-[20px] text-muted">
              {play.explanation}
            </Text>
          ))
        : null}
    </Pressable>
  )
}
