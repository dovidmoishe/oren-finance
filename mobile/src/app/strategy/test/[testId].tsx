import { ActivityIndicator, ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Loading, Notice, Pill, Section, StrategyGate } from '@/components/strategies/parts'
import { TestChart } from '@/components/strategies/test-chart'
import { formatUsd } from '@/lib/format'
import { PLAY_LABEL, changePct } from '@/lib/strategies'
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

function TestView({ test }: { test: StrategyTestView }) {
  const colors = useColors()
  if (test.status === 'running')
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-background px-10">
        <ActivityIndicator color={colors.brand} />
        <Text className="text-center font-display text-[20px] font-bold tracking-tight text-foreground">
          Testing on the last 2 weeks…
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
          <Text className="text-[15px] text-muted">The rules ended with</Text>
          <Money value={result.endUsd} className="text-[44px] font-semibold leading-[50px]" />
          <View className="flex-row items-center gap-1.5">
            {change !== null ? <ChangeText value={change} className="text-[15px]" /> : null}
            <Text className="text-[15px] text-muted">
              · holding instead {formatUsd(result.buyAndHoldEndUsd)}
              {holdChange !== null ? ` (${holdChange >= 0 ? '+' : ''}${holdChange.toFixed(2)}%)` : ''}
            </Text>
          </View>
          <Text className="mt-1 text-[13px] text-muted">
            {sessionDate(result.window.from)} to {sessionDate(result.window.to)} · {result.window.sessions} market days
            · {formatUsd(result.startingUsd)} of paper money
          </Text>
        </View>

        <View className="rounded-[24px] border border-border bg-panel p-4">
          <TestChart result={result} />
        </View>

        {test.summary ? (
          <Section
            title="Summary"
            aside={
              test.summaryModel && test.summaryModel !== 'template'
                ? `Written by ${test.summaryModel} from the recorded plays and numbers only`
                : 'Built from the recorded plays and numbers'
            }
          >
            <Text className="text-[15px] leading-[22px] text-foreground">{test.summary}</Text>
          </Section>
        ) : null}

        <Text className="text-[14px] text-muted">
          {result.fills === 0 ? 'No trades' : `${result.fills} trade${result.fills === 1 ? '' : 's'}`} ·{' '}
          {result.skips === 0 ? 'none skipped' : `${result.skips} skipped`} · {formatUsd(result.costUsd)} in trading
          costs
        </Text>

        {result.stop ? (
          <Notice>
            <Text className="text-[14px] text-foreground">
              A limit stopped it on {result.stop.session}: {result.stop.cause}
            </Text>
          </Notice>
        ) : null}

        <View className="gap-2">
          <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">Day by day</Text>
          {result.days.map((day) => (
            <DayRow key={day.session} day={day} />
          ))}
        </View>

        {result.warnings.length ? (
          <Section title="Notes">
            {result.warnings.map((warning) => (
              <Text key={warning} className="text-[14px] leading-[20px] text-foreground">
                · {warning}
              </Text>
            ))}
          </Section>
        ) : null}
        <Text className="text-[12px] leading-[17px] text-muted">
          A test on two weeks of past data. It is not a prediction.
        </Text>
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

const PLAY_TONE: Record<TestPlayKind, 'positive' | 'negative' | 'neutral' | 'warning'> = {
  buy: 'positive',
  sell: 'negative',
  skip: 'warning',
  hold: 'neutral',
  error: 'negative',
}

/** An NYSE session date (YYYY-MM-DD) as "Mon, Nov 24", read in UTC so it never shifts a day. */
const sessionDate = (session: string, weekday = false) =>
  new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: weekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

function DayRow({ day }: { day: TestDay }) {
  const date = sessionDate(day.session, true)
  return (
    <View className="gap-2 rounded-[18px] bg-panel-subtle p-3.5">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[15px] font-semibold text-foreground">{date}</Text>
        <Text className="font-money text-[15px] font-semibold tabular-nums text-foreground">
          {formatUsd(day.equityUsd)}
        </Text>
      </View>
      {day.plays.map((play, index) => (
        <View key={index} className="gap-1">
          <View className={cn('flex-row items-center gap-2')}>
            <Pill tone={PLAY_TONE[play.kind]}>{PLAY_LABEL[play.kind]}</Pill>
            {play.asset ? <Text className="text-[14px] font-semibold text-foreground">{play.asset}</Text> : null}
            {play.usd !== null ? (
              <Text className="font-money text-[14px] tabular-nums text-muted">{formatUsd(play.usd)}</Text>
            ) : null}
          </View>
          <Text className="text-[14px] leading-[20px] text-foreground">{play.explanation}</Text>
        </View>
      ))}
    </View>
  )
}
