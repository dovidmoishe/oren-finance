import { ActivityIndicator, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Check as CheckIcon, Route } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { draftStages } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useAgentStore } from '@/store/agent-store'
import { useDiscardDraft, useStrategyDraft } from '@/store/strategies-queries'
import type { StrategyDraftArtifact, StrategyDraftView } from '@/types/strategies'

/**
 * A strategy the agent is writing from the user's idea. It polls the draft until it is
 * checked, then shows what the rules do and opens the plan to start it on paper.
 */
export function StrategyDraftCard({ artifact }: { artifact: StrategyDraftArtifact }) {
  const colors = useColors()
  const draft = useStrategyDraft(artifact.draftId)
  return (
    <Card className="gap-3 p-4">
      <View className="flex-row items-center gap-2">
        <Route size={15} color={colors.brand} />
        <Text className="text-[13px] font-semibold uppercase tracking-wider text-muted">
          Playbook draft · paper money
        </Text>
      </View>
      {draft.data ? (
        <DraftBody draft={draft.data} />
      ) : draft.error ? (
        <Text className="text-[15px] text-muted">This draft could not be loaded.</Text>
      ) : (
        <Text className="text-[15px] text-foreground">{artifact.thesis}</Text>
      )}
    </Card>
  )
}

function DraftBody({ draft }: { draft: StrategyDraftView }) {
  const router = useRouter()
  const send = useAgentStore((s) => s.send)
  const discard = useDiscardDraft(draft.id)

  if (draft.status === 'drafting') return <Drafting draft={draft} />

  if (draft.status === 'declined' || draft.status === 'failed')
    return (
      <View className="gap-2">
        <Text className="text-[17px] font-semibold text-foreground">
          {draft.status === 'declined' ? 'Oren can’t write this one' : 'Drafting stopped'}
        </Text>
        {draft.reason ? <Text className="text-[15px] leading-[21px] text-foreground">{draft.reason}</Text> : null}
        <Text className="text-[14px] leading-[20px] text-muted">
          {draft.status === 'declined'
            ? 'Playbooks only read daily closing prices of their assets and QQQ. Try an idea built on prices, such as a trend, a moving average or which asset is strongest.'
            : 'Try again, or make the idea simpler: fewer assets, or one condition to check.'}
        </Text>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => void send(`Help me turn this into an idea Oren can test: ${draft.thesis}`)}
        >
          Try another way
        </Button>
      </View>
    )

  const result = draft.result
  if (!result || !draft.versionId) return <Text className="text-[15px] text-muted">{draft.thesis}</Text>
  const versionId = draft.versionId

  return (
    <View className="gap-3">
      <View className="gap-1">
        <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">{result.card.name}</Text>
        <Text className="text-[15px] leading-[21px] text-foreground">{result.card.summary}</Text>
      </View>
      {result.card.changesFromThesis.length ? (
        <View className="gap-1">
          <Text className="text-[13px] font-semibold text-muted">What it changed from your idea</Text>
          {result.card.changesFromThesis.map((change) => (
            <Text key={change} className="text-[14px] leading-[20px] text-foreground">
              · {change}
            </Text>
          ))}
        </View>
      ) : (
        <Text className="text-[14px] text-muted">It does what you asked.</Text>
      )}
      <View className="gap-0.5 rounded-[14px] bg-panel-subtle p-3">
        {result.limitLines.slice(0, 3).map((line) => (
          <Text key={line} className="text-[13px] leading-[18px] text-muted">
            {line}
          </Text>
        ))}
      </View>
      <Text className="text-[12px] text-muted">Written by {draft.authorModel}. Passed every gate.</Text>

      {draft.discarded ? (
        <Text className="text-[14px] text-muted">Discarded. The playbook stays in your list, unstarted.</Text>
      ) : (
        <>
          <Button size="sm" onPress={() => router.push({ pathname: '/playbook/[versionId]', params: { versionId } })}>
            See the playbook
          </Button>
          <View className="flex-row gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              onPress={() =>
                void send(`I'd like to change something in the playbook “${result.card.name}” (version ${versionId}).`)
              }
            >
              Change something
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="flex-1"
              loading={discard.isPending}
              onPress={() => discard.mutate(undefined, { onError: () => haptic.error() })}
            >
              Discard
            </Button>
          </View>
        </>
      )}
    </View>
  )
}

function Drafting({ draft }: { draft: StrategyDraftView }) {
  const colors = useColors()
  return (
    <View className="gap-3">
      <View className="gap-1">
        <Text className="text-[17px] font-semibold text-foreground">Writing your playbook</Text>
        <Text className="text-[14px] leading-[20px] text-muted">{draft.thesis}</Text>
      </View>
      <View className="gap-2">
        {draftStages(draft.progress?.step).map((stage) => (
          <View key={stage.label} className="flex-row items-center gap-2.5">
            <View
              className={cn(
                'size-5 items-center justify-center rounded-full',
                stage.state === 'done' ? 'bg-positive-soft' : stage.state === 'active' ? 'bg-brand-soft' : 'bg-default',
              )}
            >
              {stage.state === 'done' ? (
                <CheckIcon size={12} color={colors.positive} strokeWidth={3} />
              ) : stage.state === 'active' ? (
                <ActivityIndicator size="small" color={colors.brand} style={{ transform: [{ scale: 0.6 }] }} />
              ) : null}
            </View>
            <Text className={cn('text-[15px]', stage.state === 'waiting' ? 'text-muted' : 'text-foreground')}>
              {stage.label}
            </Text>
          </View>
        ))}
      </View>
      {draft.progress?.label ? <Text className="text-[13px] text-muted">{draft.progress.label}</Text> : null}
      <Text className="text-[12px] leading-[17px] text-muted">
        Usually 1 to 5 minutes, longer with more assets. You can keep chatting; this card updates by itself. Paper only:
        nothing is bought or sold.
      </Text>
    </View>
  )
}
