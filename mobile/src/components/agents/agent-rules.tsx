import { Pressable, ScrollView, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { LimitsEditor } from '@/components/strategies/limits-editor'
import { ParamsEditor } from '@/components/strategies/params-editor'
import { KeyNumbers, Lines, Loading } from '@/components/strategies/parts'
import { formatCompactUsd, formatUsd } from '@/lib/format'
import { costsLastYear, initialParams, limitErrors, microUsd, paramErrors } from '@/lib/strategies'
import { useSavedDraft } from '@/hooks/use-saved-draft'
import { haptic } from '@/services/haptics'
import { useRunChange, useStrategyVersion } from '@/store/strategies-queries'
import type { Params, RunLimitsDoc, StrategyRunView } from '@/types/strategies'

/** The rules the agent follows, folded away: settings, limits, how it works, its code and playbook. */
export function AgentRules({
  run,
  versionId,
  maxCostBudgetPct,
}: {
  run: StrategyRunView
  /** The playbook version the agent follows. */
  versionId: string
  maxCostBudgetPct: number
}) {
  const router = useRouter()
  const colors = useColors()
  const change = useRunChange(run.id)
  // Drafts follow the saved rules until edited, so a change applied from Needs you shows here
  // instead of being undone by the next save.
  const paramsDraft = useSavedDraft<Params>(initialParams(run.paramsSchema, run.params))
  const limitsDraft = useSavedDraft<RunLimitsDoc>(run.limits)
  const params = paramsDraft.draft
  const limits = limitsDraft.draft
  const ended = run.status === 'ended'
  const busy = change.params.isPending || change.limits.isPending
  const failed = change.params.error ?? change.limits.error
  const done = { onSuccess: () => haptic.success(), onError: () => haptic.error() }
  const paramIssues = paramErrors(run.paramsSchema, params)
  const limitIssues = limitErrors(limits, maxCostBudgetPct)
  const book = run.book

  return (
    <View className="gap-3">
      <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">Rules</Text>
      <DisclosureGroup>
        <Disclosure first title="How it works">
          <Text className="text-[15px] leading-[22px] text-foreground">{run.card.summary}</Text>
          <KeyNumbers card={run.card} />
        </Disclosure>
        {ended ? null : (
          <Disclosure title="Settings" detail={String(Object.keys(run.paramsSchema).length)}>
            <ParamsEditor schema={run.paramsSchema} value={params} onChange={paramsDraft.setDraft} disabled={busy} />
            {paramsDraft.outdated ? <OutdatedNote onReset={paramsDraft.reset} /> : null}
            {paramIssues.length ? <Text className="text-[13px] text-negative">{paramIssues[0]}</Text> : null}
            <Button
              size="sm"
              disabled={paramIssues.length > 0}
              loading={change.params.isPending}
              onPress={() => change.params.mutate(params, done)}
            >
              Save settings
            </Button>
          </Disclosure>
        )}
        <Disclosure title="Limits" detail={`Stop at −${run.limits.maxDrawdownPct}%`}>
          <Text className="text-[13px] text-muted">
            Cash {formatCompactUsd(book ? microUsd(book.cashUsdcRaw) : undefined)} · costs{' '}
            {book ? formatUsd(costsLastYear(book)) : '—'} in 12 months
          </Text>
          {ended ? (
            <Lines items={run.limitLines} />
          ) : (
            <>
              <LimitsEditor
                value={limits}
                maxCostBudgetPct={maxCostBudgetPct}
                onChange={limitsDraft.setDraft}
                disabled={busy}
              />
              {limitsDraft.outdated ? <OutdatedNote onReset={limitsDraft.reset} /> : null}
              {limitIssues.length ? <Text className="text-[13px] text-negative">{limitIssues[0]}</Text> : null}
              <Button
                size="sm"
                disabled={limitIssues.length > 0}
                loading={change.limits.isPending}
                onPress={() => change.limits.mutate(limits, done)}
              >
                Approve these limits
              </Button>
            </>
          )}
        </Disclosure>
        <Disclosure title="Code">
          <Code versionId={versionId} />
        </Disclosure>
        <Pressable
          accessibilityRole="link"
          onPressIn={haptic.tap}
          onPress={() => router.push({ pathname: '/playbook/[versionId]', params: { versionId } })}
          className="min-h-14 flex-row items-center gap-3 border-t border-border px-4 active:opacity-60"
        >
          <Text className="flex-1 text-[16px] font-medium text-foreground">Playbook</Text>
          <Text numberOfLines={1} className="max-w-[55%] text-[14px] text-muted">
            {run.strategyName}
          </Text>
          <ChevronRight size={16} color={colors.muted} />
        </Pressable>
      </DisclosureGroup>
      {failed ? <Text className="text-[13px] text-negative">That did not work: {failed.message}</Text> : null}
    </View>
  )
}

/** Edits made on top of rules that have changed since, with a way back to the saved ones. */
function OutdatedNote({ onReset }: { onReset: () => void }) {
  return (
    <View className="flex-row items-center gap-2 rounded-[14px] bg-warning-soft px-3 py-2.5">
      <Text className="flex-1 text-[13px] leading-[18px] text-foreground">
        These changed since you started editing. Saving replaces them with your edits.
      </Text>
      <Pressable accessibilityRole="button" onPressIn={haptic.tap} onPress={onReset} hitSlop={8}>
        <Text className="text-[13px] font-semibold text-foreground">Use saved</Text>
      </Pressable>
    </View>
  )
}

/** The playbook's code, fetched only once the row is opened. */
function Code({ versionId }: { versionId: string }) {
  const version = useStrategyVersion(versionId)
  if (version.isPending) return <Loading />
  if (!version.data) return <Text className="text-[14px] text-muted">{version.error?.message ?? 'Could not load'}</Text>
  return (
    <ScrollView horizontal className="rounded-[14px] bg-panel" contentContainerClassName="p-3">
      <Text selectable className="font-mono text-[12px] leading-[17px] text-foreground">
        {version.data.source}
      </Text>
    </ScrollView>
  )
}
