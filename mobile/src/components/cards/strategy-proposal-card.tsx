import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowRight } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import { useRunChange } from '@/store/strategies-queries'
import type { StrategyRunProposal } from '@/types/strategies'

/** A change Oren suggests for one of the user's agents. Only the user's Apply sends it. */
export function StrategyProposalCard({ proposal }: { proposal: StrategyRunProposal }) {
  const router = useRouter()
  const colors = useColors()
  const change = useRunChange(proposal.runId)
  const [applied, setApplied] = useState(false)
  const busy = change.params.isPending || change.limits.isPending
  const failed = change.params.error ?? change.limits.error

  const apply = async () => {
    try {
      if (proposal.nextParams) await change.params.mutateAsync(proposal.nextParams)
      if (proposal.nextLimits) await change.limits.mutateAsync(proposal.nextLimits)
      haptic.success()
      setApplied(true)
    } catch {
      // The mutation keeps the error, shown below.
      haptic.error()
    }
  }

  return (
    <Card className="gap-3 p-4">
      <Text className="text-[13px] font-semibold uppercase tracking-wider text-muted">Change to {proposal.name}</Text>
      <Text className="text-[15px] leading-[21px] text-foreground">{proposal.reason}</Text>

      {proposal.params.map((p) => (
        <View key={p.name} className="flex-row items-center gap-2">
          <Text className="flex-1 text-[15px] text-foreground">{p.label}</Text>
          <Text className="font-money text-[15px] tabular-nums text-muted">{p.from ?? '—'}</Text>
          <ArrowRight size={14} color={colors.muted} />
          <Text className="font-money text-[15px] font-semibold tabular-nums text-foreground">{p.to}</Text>
        </View>
      ))}
      {proposal.limits ? (
        <View className="gap-1 rounded-[14px] bg-panel-subtle p-3">
          <Text className="text-[13px] font-semibold text-muted">New limits</Text>
          {proposal.limits.to.map((line) => (
            <Text key={line} className="text-[14px] leading-[20px] text-foreground">
              {line}
            </Text>
          ))}
        </View>
      ) : null}

      {failed ? <Text className="text-[13px] text-negative">That did not work: {failed.message}</Text> : null}
      {applied ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={() => router.push({ pathname: '/agent/[runId]', params: { runId: proposal.runId } })}
        >
          Applied · see the agent
        </Button>
      ) : (
        <Button size="sm" loading={busy} onPress={() => void apply()}>
          Apply
        </Button>
      )}
    </Card>
  )
}
