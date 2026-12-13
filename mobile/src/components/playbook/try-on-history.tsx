import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { TestWindowPicker } from '@/components/strategies/test-window-picker'
import { formatUsd } from '@/lib/format'
import { TEST_FUNDS, changePct } from '@/lib/strategies'
import { CUSTOM_PERIOD, periodPhrase, rangeLabel, testWindowBody, type TestWindow } from '@/lib/test-window'
import { haptic } from '@/services/haptics'
import { useStartTest, useStrategies, useStrategyTests } from '@/store/strategies-queries'
import type { Params, StrategyTestView } from '@/types/strategies'

/** Every earlier try of this playbook, newest first. */
export function RecentTries({ versionId }: { versionId: string }) {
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
export function TestLauncher({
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
    <View className="gap-3">
      <View className="gap-1">
        <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">
          Try it on history first
        </Text>
        <Text className="text-[14px] leading-[20px] text-muted">
          Oren replays past prices on its servers using paper money. An AI provider may receive results and rule checks for the summary. Its retention policy applies.
        </Text>
      </View>
      {periods ? <TestWindowPicker periods={periods.periods} value={window} onChange={setPicked} /> : null}
      <Button variant="secondary" disabled={disabled || !range} loading={start.isPending} onPress={run}>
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
      className="flex-row items-center gap-3 rounded-[16px] bg-background px-3.5 py-3 active:opacity-70"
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
