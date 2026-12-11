import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowUpRight, Sparkles } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { proposalLines, retestId, writtenByModel, type RunFinding } from '@/lib/agents'
import { haptic } from '@/services/haptics'
import { useFindingAction, useRunFindings } from '@/store/strategies-queries'

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/**
 * What the Watcher and the Re-tester found on this agent, shown only while something is open.
 * A proposed change applies only on the user's tap, and the server checks it again.
 */
export function NeedsYou({ runId, ended }: { runId: string; ended: boolean }) {
  const findings = useRunFindings(runId)
  const act = useFindingAction(runId)
  const open = (findings.data ?? []).filter((f) => f.status === 'open')
  if (!open.length) return null
  const busyId = act.isPending ? act.variables?.findingId : undefined

  return (
    <View className="gap-3">
      <View className="flex-row items-center gap-2">
        <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">Needs you</Text>
        <View className="rounded-full bg-warning-soft px-2 py-0.5">
          <Text className="font-money text-[12px] font-semibold text-warning">{open.length}</Text>
        </View>
      </View>
      {open.map((finding) => (
        <FindingCard
          key={finding.id}
          finding={finding}
          ended={ended}
          busy={busyId === finding.id}
          disabled={act.isPending}
          onAct={(action) =>
            act.mutate(
              { findingId: finding.id, action },
              { onSuccess: () => haptic.success(), onError: () => haptic.error() },
            )
          }
        />
      ))}
      {act.error ? <Text className="text-[13px] text-negative">That did not work: {act.error.message}</Text> : null}
    </View>
  )
}

function FindingCard({
  finding,
  ended,
  busy,
  disabled,
  onAct,
}: {
  finding: RunFinding
  ended: boolean
  busy: boolean
  disabled: boolean
  onAct: (action: 'apply' | 'dismiss') => void
}) {
  const colors = useColors()
  const router = useRouter()
  const lines = finding.proposal ? proposalLines(finding.proposal) : []
  const retest = retestId(finding)
  const byModel = writtenByModel(finding)

  return (
    <View className="gap-3 rounded-[22px] border border-border bg-panel p-4">
      <Text className="text-[15px] leading-[21px] text-foreground">{finding.note}</Text>
      <View className="flex-row items-center gap-1">
        {byModel ? <Sparkles size={12} color={colors.muted} /> : null}
        <Text className="text-[12px] text-muted">
          {byModel ? 'Written by your agent' : 'From Oren’s checks'} · {when(finding.openedAt)}
        </Text>
      </View>
      {retest ? (
        <Pressable
          accessibilityRole="link"
          onPressIn={haptic.tap}
          onPress={() => router.push({ pathname: '/playbook/try/[testId]', params: { testId: retest } })}
          className="flex-row items-center gap-1 self-start active:opacity-60"
        >
          <Text className="text-[13px] font-medium text-foreground">See the retest</Text>
          <ArrowUpRight size={13} color={colors.foreground} />
        </Pressable>
      ) : null}
      {lines.length ? (
        <View className="gap-1 rounded-[14px] bg-panel-subtle p-3">
          <Text className="text-[13px] font-semibold text-muted">Proposed change</Text>
          {lines.map((line) => (
            <Text key={line} className="font-money text-[14px] tabular-nums text-foreground">
              {line}
            </Text>
          ))}
          {finding.proposal?.reason ? (
            <Text className="text-[13px] leading-[18px] text-muted">{finding.proposal.reason}</Text>
          ) : null}
        </View>
      ) : null}
      {ended ? null : (
        <View className="flex-row gap-2">
          {lines.length ? (
            <Button size="sm" className="flex-1" loading={busy} disabled={disabled} onPress={() => onAct('apply')}>
              Apply change
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" className="flex-1" disabled={disabled} onPress={() => onAct('dismiss')}>
            Dismiss
          </Button>
        </View>
      )}
    </View>
  )
}
