import { useEffect, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { Lines, Loading, Notice, StrategyGate } from '@/components/strategies/parts'
import { TestProgress } from '@/components/strategies/test-progress'
import { Fade } from '@/components/ui/fade'
import { StockLogo } from '@/components/ui/stock-logo'
import { haptic } from '@/services/haptics'
import { useTickerLogos } from '@/store/stock-queries'
import { HistoryReplay } from '@/components/history-replay/history-replay'
import { TestChart } from '@/components/strategies/test-chart'
import { formatUsd } from '@/lib/format'
import { rangeLabel } from '@/lib/test-window'
import { changePct } from '@/lib/strategies'
import { useStrategyTest } from '@/store/strategies-queries'
import type { StrategyTestResult, StrategyTestView, TestDay, TestPlayKind } from '@/types/strategies'

export default function TryOnHistoryScreen() {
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

function TestView({ test }: { test: StrategyTestView }) {
  const settling = useSettling(test.status)
  if (test.status === 'running' || settling)
    return (
      <TestProgress windowStart={test.windowStart} windowEnd={test.windowEnd} finished={test.status !== 'running'} />
    )
  if (test.status === 'failed' || !test.result)
    return (
      <View className="flex-1 bg-background p-5">
        <Notice tone="negative">
          <Text className="text-[15px] font-semibold text-foreground">The try did not finish</Text>
          {test.error ? <Text className="text-[14px] text-foreground">{test.error}</Text> : null}
        </Notice>
      </View>
    )
  return (
    <Animated.View entering={FadeIn.duration(360)} className="flex-1">
      <TestResult test={test} result={test.result} />
    </Animated.View>
  )
}

/**
 * True for a moment after a try watched on this screen finishes, so every step can read done
 * before the result replaces them. A try that was already finished opens straight away.
 */
function useSettling(status: StrategyTestView['status']) {
  const reduced = useReducedMotion()
  const [settled, setSettled] = useState(status !== 'running')
  useEffect(() => {
    if (status === 'running' || settled) return
    if (status === 'done') haptic.success()
    else haptic.error()
    const id = setTimeout(() => setSettled(true), reduced ? 0 : 900)
    return () => clearTimeout(id)
  }, [status, settled, reduced])
  return !settled
}

function TestResult({ test, result }: { test: StrategyTestView; result: StrategyTestResult }) {
  const router = useRouter()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const change = changePct(result.endUsd, result.startingUsd)
  const holdChange = changePct(result.buyAndHoldEndUsd, result.startingUsd)
  const range = rangeLabel(result.window.from, result.window.to)

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-9 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: 132 + insets.bottom }}
      >
        <View className="gap-1.5">
          <Text className="text-[14px] text-muted">
            {range ?? 'On history'} · {result.window.sessions} market days
          </Text>
          <Money value={result.endUsd} className="text-[46px] font-semibold leading-[52px]" />
          <View className="flex-row flex-wrap items-baseline gap-x-2">
            {change !== null ? <ChangeText value={change} className="text-[16px]" /> : null}
            {holdChange !== null ? (
              <Text className="text-[15px] text-muted">
                Holding {result.assets.join(', ')} {holdChange >= 0 ? '+' : '−'}
                {Math.abs(holdChange).toFixed(2)}%
              </Text>
            ) : null}
          </View>
        </View>

        <View className="gap-4">
          <TestChart result={result} />
          {result.days.length > 0 ? <HistoryReplay result={result} /> : null}
        </View>

        <View className="flex-row">
          <Stat label="Trades" value={String(result.fills)} />
          <Stat label="Skipped" value={String(result.skips)} />
          <Stat label="Costs" value={formatUsd(result.costUsd)} />
        </View>

        {result.stop ? (
          <Notice>
            <Text className="text-[14px] text-foreground">
              A limit stopped it on {sessionDate(result.stop.session)}: {result.stop.cause}
            </Text>
          </Notice>
        ) : null}

        {test.summary ? (
          <View className="gap-2">
            <Heading>What happened</Heading>
            <Summary text={test.summary} />
          </View>
        ) : null}

        <View>
          <Heading>Day by day</Heading>
          <View className="mt-1">
            {result.days.map((day, index) => (
              <DayRow key={day.session} day={day} first={index === 0} />
            ))}
          </View>
        </View>

        {result.warnings.length ? (
          <DisclosureGroup>
            <Disclosure first title="Notes" detail={String(result.warnings.length)}>
              <Lines items={result.warnings} />
            </Disclosure>
          </DisclosureGroup>
        ) : null}
        <Text className="text-[12px] leading-[17px] text-muted">
          Paper money on past prices. It shows how the rules behaved, not what they will return.
        </Text>
      </ScrollView>

      <View pointerEvents="box-none" className="absolute inset-x-0 bottom-0">
        <Fade edge="bottom" height={40} color={colors.background} />
        <View className="bg-background px-5 pt-1" style={{ paddingBottom: insets.bottom + 10 }}>
          <Button
            onPress={() =>
              router.replace({
                pathname: '/playbook/[versionId]',
                params: {
                  versionId: test.versionId,
                  params: JSON.stringify(test.params),
                  assets: test.assets.join(','),
                },
              })
            }
          >
            Start an agent with these settings
          </Button>
        </View>
      </View>
    </View>
  )
}

function Heading({ children }: { children: string }) {
  return <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">{children}</Text>
}

/** One figure in the row under the chart: no box, just the label over the number. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-1 gap-0.5">
      <Text className="text-[13px] text-muted">{label}</Text>
      <Text className="font-money text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{value}</Text>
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
