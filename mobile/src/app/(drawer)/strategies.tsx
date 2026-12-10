import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { cn } from 'heroui-native/utils'
import { Plus } from 'lucide-react-native'
import { ChangeText } from '@/components/ui/change-text'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { Loading, StrategyGate } from '@/components/strategies/parts'
import { TickerStack } from '@/components/strategies/ticker-stack'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { RUN_STATUS_LABEL, changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useComposerDraft } from '@/store/composer-draft-store'
import { useStrategies, useStrategyRuns } from '@/store/strategies-queries'
import type { RunStatus, StrategyRunSummary, StrategySummary } from '@/types/strategies'

export default function StrategiesScreen() {
  return (
    <StrategyGate>
      <StrategiesHome />
    </StrategyGate>
  )
}

function StrategiesHome() {
  const strategies = useStrategies()
  const runs = useStrategyRuns()
  const pull = usePullRefresh(() => Promise.all([strategies.refetch(), runs.refetch()]))
  const router = useRouter()
  const startDraft = useComposerDraft((s) => s.start)
  const space = useFloatingBarSpace()
  // Strategies are written in chat, where Oren drafts the rules and tests them.
  const newStrategy = () => {
    startDraft('Write me a strategy that ')
    router.navigate('/')
  }

  if (strategies.isPending || runs.isPending) return <Loading />

  const list = strategies.data?.strategies ?? []
  const mine = list.filter((s) => s.authorKind !== 'oren')
  const builtIn = list.filter((s) => s.authorKind === 'oren')
  const error = strategies.error ?? runs.error

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="gap-9 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: space }}
        refreshControl={<RefreshControl {...pull} />}
      >
        {error ? <Text className="text-[14px] text-negative">{error.message}</Text> : null}

        {runs.data?.length ? (
          <Group title="On paper">
            {runs.data.map((run, index) => (
              <RunRow key={run.id} run={run} index={index} />
            ))}
          </Group>
        ) : null}

        <Group title="Yours">
          {mine.length ? (
            mine.map((s, index) => <StrategyRow key={s.id} strategy={s} index={index} />)
          ) : (
            <Text className="text-[15px] text-muted">Ask Oren in chat to write one.</Text>
          )}
        </Group>

        {builtIn.length ? (
          <Group title="From Oren">
            {builtIn.map((s, index) => (
              <StrategyRow key={s.id} strategy={s} index={index} />
            ))}
          </Group>
        ) : null}
      </ScrollView>
      <FloatingBar actions={[{ label: 'New strategy', icon: Plus, onPress: newStrategy }]} />
    </View>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-1">
      <Text className="mb-1 font-display text-[22px] font-bold tracking-tight text-foreground">{title}</Text>
      {children}
    </View>
  )
}

const DOT: Record<RunStatus, string> = { running: 'bg-positive', held: 'bg-warning', ended: 'bg-muted' }

function RunRow({ run, index }: { run: StrategyRunSummary; index: number }) {
  const router = useRouter()
  const change = changePct(run.valueUsd, run.startingUsd)
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        onPressIn={haptic.tap}
        onPress={() => router.push({ pathname: '/strategy/run/[runId]', params: { runId: run.id } })}
        className="-mx-3 flex-row items-center gap-3.5 rounded-[18px] px-3 py-3 active:bg-default"
      >
        <TickerStack tickers={run.assets} size={30} max={3} />
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={1} className="text-[17px] font-semibold text-foreground">
            {run.name}
          </Text>
          <View className="flex-row items-center gap-1.5">
            <View className={cn('size-1.5 rounded-full', DOT[run.status])} />
            <Text className="text-[14px] text-muted">{RUN_STATUS_LABEL[run.status]}</Text>
          </View>
        </View>
        <View className="items-end gap-0.5">
          <Money value={run.valueUsd ?? undefined} className="text-[17px] font-semibold" />
          {change !== null ? <ChangeText value={change} className="text-[14px]" /> : null}
        </View>
      </Pressable>
    </Animated.View>
  )
}

function StrategyRow({ strategy: s, index }: { strategy: StrategySummary; index: number }) {
  const router = useRouter()
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        onPressIn={haptic.tap}
        onPress={() => router.push({ pathname: '/strategy/[versionId]', params: { versionId: s.versionId } })}
        className="-mx-3 gap-2.5 rounded-[18px] px-3 py-3.5 active:bg-default"
      >
        <View className="flex-row items-center justify-between gap-3">
          <Text numberOfLines={1} className="flex-1 text-[17px] font-semibold text-foreground">
            {s.name}
          </Text>
          {s.defaultAssets.length ? <TickerStack tickers={s.defaultAssets} size={24} max={4} /> : null}
        </View>
        <Text numberOfLines={2} className="text-[14px] leading-[20px] text-muted">
          {s.summary}
        </Text>
      </Pressable>
    </Animated.View>
  )
}
