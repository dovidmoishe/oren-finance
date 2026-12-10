import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useRouter } from 'expo-router'
import { ArrowUp, ChevronRight } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { ChangeText } from '@/components/ui/change-text'
import { Money } from '@/components/ui/money'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Loading, Pill, RunStatusPill, StrategyGate } from '@/components/strategies/parts'
import { useAskOren } from '@/components/strategies/use-ask-oren'
import { relativeTime } from '@/lib/format'
import { AUTHOR_LABEL, VERSION_STATUS_LABEL, changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { usePullRefresh } from '@/hooks/use-pull-refresh'
import { useStrategies, useStrategyRuns } from '@/store/strategies-queries'
import type { StrategyRunSummary, StrategySummary } from '@/types/strategies'

/** Ideas the agent can write today: strategies read daily closes of their assets and QQQ. */
const IDEAS = [
  'Hold QQQ while it is above its 200-day average, cash below',
  'Each month, hold the strongest of SPY, QQQ and IWM',
  'Buy NVDA after three down days, sell after a 5% gain',
]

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

  if (strategies.isPending || runs.isPending) return <Loading />

  const list = strategies.data?.strategies ?? []
  const mine = list.filter((s) => s.authorKind !== 'oren')
  const builtIn = list.filter((s) => s.authorKind === 'oren')

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-8 px-5 pb-12 pt-3"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl {...pull} />}
    >
      <View className="gap-2">
        <Text className="font-display text-[30px] font-bold leading-[34px] tracking-tight text-foreground">
          Rules the agent follows
        </Text>
        <Text className="text-[15px] leading-[21px] text-muted">
          Every strategy passed Oren’s checks on history since 2000. Start one on paper money with your own limits, and
          every trade comes with the rule behind it.
        </Text>
      </View>

      <IdeaComposer />

      {strategies.error || runs.error ? (
        <Text className="text-[14px] text-negative">{(strategies.error ?? runs.error)?.message}</Text>
      ) : null}

      <Group title="Your paper runs" count={runs.data?.length}>
        {runs.data?.length ? (
          runs.data.map((run, index) => <RunRow key={run.id} run={run} index={index} />)
        ) : (
          <Text className="text-[15px] text-muted">No runs yet. Pick a strategy below to start one on paper.</Text>
        )}
      </Group>

      <Group title="My strategies" count={mine.length || undefined}>
        {mine.length ? (
          mine.map((s, index) => <StrategyRow key={s.id} strategy={s} index={index} />)
        ) : (
          <Text className="text-[15px] text-muted">
            Strategies the agent writes for you appear here, with their tests and runs.
          </Text>
        )}
      </Group>

      <Group title="Built by Oren" count={builtIn.length || undefined}>
        {builtIn.map((s, index) => (
          <StrategyRow key={s.id} strategy={s} index={index} />
        ))}
      </Group>
    </ScrollView>
  )
}

/** Describe an idea and the agent writes it as code, tests it and brings back a card in chat. */
function IdeaComposer() {
  const colors = useColors()
  const ask = useAskOren()
  const [idea, setIdea] = useState('')
  const ready = idea.trim().length > 8
  const write = (text: string) => ask(`Write me a strategy: ${text.trim()}`)

  return (
    <View className="gap-3 rounded-[24px] bg-brand-soft p-4">
      <Text className="text-[15px] font-semibold text-brand-text">Describe a strategy</Text>
      <View className="flex-row items-end gap-2 rounded-[18px] bg-panel p-2 pl-3.5">
        <TextInput
          accessibilityLabel="Your strategy idea"
          value={idea}
          onChangeText={setIdea}
          placeholder="When should it buy, and when sell?"
          placeholderTextColor={colors.muted}
          multiline
          className="max-h-28 min-h-10 flex-1 py-2 text-[16px] text-foreground"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Write it"
          disabled={!ready}
          onPressIn={haptic.tap}
          onPress={() => write(idea)}
          className={cn('size-9 items-center justify-center rounded-full bg-ink', !ready && 'opacity-30')}
        >
          <ArrowUp size={18} color={colors.inkForeground} strokeWidth={2.5} />
        </Pressable>
      </View>
      <View className="gap-1.5">
        {IDEAS.map((text) => (
          <Pressable
            key={text}
            accessibilityRole="button"
            onPressIn={haptic.tap}
            onPress={() => setIdea(text)}
            className="rounded-[12px] px-1 py-1.5 active:opacity-60"
          >
            <Text className="text-[14px] text-brand-text">{text}</Text>
          </Pressable>
        ))}
      </View>
      <Text className="text-[12px] leading-[17px] text-brand-text/80">
        Strategies read the daily closes of their assets and QQQ. The agent writes and checks it in a few minutes;
        nothing is bought or sold.
      </Text>
    </View>
  )
}

function Group({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return (
    <View className="gap-1">
      <View className="mb-1 flex-row items-baseline justify-between">
        <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">{title}</Text>
        {count ? <Text className="font-money text-[13px] tabular-nums text-muted">{count}</Text> : null}
      </View>
      {children}
    </View>
  )
}

function RunRow({ run, index }: { run: StrategyRunSummary; index: number }) {
  const router = useRouter()
  const colors = useColors()
  const change = changePct(run.valueUsd, run.startingUsd)
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        onPressIn={haptic.tap}
        onPress={() => router.push({ pathname: '/strategy/run/[runId]', params: { runId: run.id } })}
        className="-mx-2 flex-row items-center gap-3 rounded-[16px] px-2 py-3 active:bg-default"
      >
        <View className="flex-1 gap-1">
          <View className="flex-row items-center gap-2">
            <Text numberOfLines={1} className="shrink text-[17px] font-semibold text-foreground">
              {run.name}
            </Text>
            <RunStatusPill status={run.status} />
          </View>
          <Text numberOfLines={1} className="text-[14px] text-muted">
            {run.holdReasons[0] ??
              (run.lastDecisionAt
                ? `${run.assets.join(', ')} · decided ${relativeTime(run.lastDecisionAt)} ago`
                : `${run.assets.join(', ')} · waits for the next market session`)}
          </Text>
        </View>
        <View className="items-end">
          <Money value={run.valueUsd ?? undefined} className="text-[17px] font-semibold" />
          {change !== null ? <ChangeText value={change} className="text-[14px]" /> : null}
        </View>
        <ChevronRight size={16} color={colors.muted} />
      </Pressable>
    </Animated.View>
  )
}

function StrategyRow({ strategy: s, index }: { strategy: StrategySummary; index: number }) {
  const router = useRouter()
  const colors = useColors()
  return (
    <Animated.View entering={FadeInDown.delay(40 * Math.min(index, 6)).duration(260)}>
      <Pressable
        accessibilityRole="button"
        onPressIn={haptic.tap}
        onPress={() => router.push({ pathname: '/strategy/[versionId]', params: { versionId: s.versionId } })}
        className="-mx-2 flex-row items-center gap-3 rounded-[16px] px-2 py-3 active:bg-default"
      >
        <View className="flex-1 gap-1.5">
          <Text className="text-[17px] font-semibold text-foreground">{s.name}</Text>
          <Text numberOfLines={2} className="text-[14px] leading-[19px] text-muted">
            {s.summary}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {s.authorKind !== 'oren' ? <Pill tone="brand">{AUTHOR_LABEL[s.authorKind]}</Pill> : null}
            <Pill tone={s.status === 'draft' ? 'neutral' : 'positive'}>{VERSION_STATUS_LABEL[s.status]}</Pill>
            {s.defaultAssets.length ? <Pill>{s.defaultAssets.join(' · ')}</Pill> : null}
            {s.costPctPerYear !== null ? <Pill>{`${s.costPctPerYear.toFixed(2)}% a year in costs`}</Pill> : null}
          </View>
        </View>
        <ChevronRight size={16} color={colors.muted} />
      </Pressable>
    </Animated.View>
  )
}
