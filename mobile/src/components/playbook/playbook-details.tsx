import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { BadgeCheck } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { ParamsEditor } from '@/components/strategies/params-editor'
import { KeyNumbers, Lines } from '@/components/strategies/parts'
import { TickerStack } from '@/components/strategies/ticker-stack'
import type { RulesCard, StrategyVersionView } from '@/types/strategies'
import { RecentTries } from './try-on-history'
import type { PlaybookSetup } from './use-playbook-setup'

/** Name, assets, whether it passed its checks, and the summary, three lines until tapped. */
export function PlaybookHeader({ card, assets }: { card: RulesCard; assets: string[] }) {
  const colors = useColors()
  const [expanded, setExpanded] = useState(false)
  return (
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
  )
}

/** The rest of the playbook, folded: history, conditions, settings, limits, tries and code. */
export function PlaybookDetails({
  version,
  setup,
  maxCostBudgetPct,
}: {
  version: StrategyVersionView
  setup: PlaybookSetup
  maxCostBudgetPct: number
}) {
  const card = version.card
  const settingCount = Object.keys(version.paramsSchema).length
  return (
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
        <ParamsEditor schema={version.paramsSchema} value={setup.params} onChange={setup.setParams} />
      </Disclosure>
      <Disclosure title="Limits" detail={`Stop at −${setup.limits.maxDrawdownPct}%`}>
        <LimitsEditor value={setup.limits} maxCostBudgetPct={maxCostBudgetPct} onChange={setup.setLimits} />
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
  )
}
