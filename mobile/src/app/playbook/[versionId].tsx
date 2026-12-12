import { ScrollView, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PlaybookDetails, PlaybookHeader } from '@/components/playbook/playbook-details'
import { StartAgentCard } from '@/components/playbook/start-agent-card'
import { TestLauncher } from '@/components/playbook/try-on-history'
import { usePlaybookSetup } from '@/components/playbook/use-playbook-setup'
import { Loading, Notice, StrategyGate, cardWarnings } from '@/components/strategies/parts'
import { Text } from '@/components/ui/text'
import { useStrategies, useStrategyVersion } from '@/store/strategies-queries'
import type { Params, StrategyVersionView } from '@/types/strategies'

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
  const insets = useSafeAreaInsets()
  const setup = usePlaybookSetup({ version, maxCostBudgetPct, testedParams, testedAssets })
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-10 px-5 pt-3"
      contentContainerStyle={{ paddingBottom: 48 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <PlaybookHeader card={version.card} assets={setup.assets} />
      {cardWarnings(version.card, maxCostBudgetPct).map((warning) => (
        <Notice key={warning}>
          <Text className="text-[14px] leading-[20px] text-foreground">{warning}</Text>
        </Notice>
      ))}
      <StartAgentCard setup={setup} defaultName={version.card.name} />
      <TestLauncher
        versionId={version.id}
        params={setup.params}
        assets={setup.assets}
        disabled={setup.errors.length > 0}
      />
      <PlaybookDetails version={version} setup={setup} maxCostBudgetPct={maxCostBudgetPct} />
      <Text className="text-[12px] leading-[17px] text-muted">
        Tries on history show how the rules behaved in the past, not what they will return.
      </Text>
    </ScrollView>
  )
}
