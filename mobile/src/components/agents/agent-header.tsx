import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Check, Ellipsis, MessageCircle, Pause, Pencil, Play, Power, X } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { ChangeText } from '@/components/ui/change-text'
import { IconButton } from '@/components/ui/icon-button'
import { Money } from '@/components/ui/money'
import { Sheet } from '@/components/ui/sheet'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useAskAgent } from '@/hooks/use-agent-chat'
import { useAgentRename } from '@/hooks/use-agent-rename'
import { AGENT_STATUS_LABEL } from '@/lib/agents'
import { changePct } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import { useRunChange } from '@/store/strategies-queries'
import type { StrategyRunView } from '@/types/strategies'
import { AgentAvatar } from './agent-avatar'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** Who the agent is and what it is worth, with Ask as the main action and the rest in a sheet. */
export function AgentHeader({ run }: { run: StrategyRunView }) {
  const colors = useColors()
  const ask = useAskAgent()
  const rename = useAgentRename(run.id, run.name)
  const { action } = useRunChange(run.id)
  const [menu, setMenu] = useState(false)
  const book = run.book
  const change = changePct(book?.lastMarkUsd, book?.startingUsd)
  const ended = run.status === 'ended'
  const done = { onSuccess: () => haptic.success(), onError: () => haptic.error() }

  const confirmEnd = () =>
    Alert.alert(`End ${run.name}?`, 'It stops for good; its activity stays.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'End agent', style: 'destructive', onPress: () => action.mutate('end', done) },
    ])
  const fromMenu = (next: () => void) => () => {
    setMenu(false)
    next()
  }

  return (
    <View className="gap-6">
      <View className="flex-row items-center gap-3.5">
        <AgentAvatar name={run.name} seed={run.id} status={run.status} size={48} />
        {rename.editing ? (
          <View className="flex-1 gap-1">
            <View className="flex-row items-center gap-1">
              <TextInput
                autoFocus
                value={rename.draft}
                onChangeText={rename.change}
                onSubmitEditing={rename.save}
                maxLength={rename.maxLength}
                returnKeyType="done"
                placeholder={run.strategyName}
                placeholderTextColor={colors.muted}
                accessibilityLabel="Agent name"
                className="h-11 flex-1 rounded-[12px] bg-panel-subtle px-3 text-[18px] font-semibold text-foreground"
              />
              <IconButton label="Save name" onPress={rename.save}>
                <Check size={19} color={colors.foreground} />
              </IconButton>
              <IconButton label="Cancel rename" onPress={rename.cancel}>
                <X size={19} color={colors.muted} />
              </IconButton>
            </View>
            {rename.error ? <Text className="text-[13px] text-negative">{rename.error}</Text> : null}
            <Text className="text-[12px] text-muted">Leave it blank to use the playbook’s name.</Text>
          </View>
        ) : (
          <View className="flex-1 gap-0.5">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Rename ${run.name}`}
              onPressIn={haptic.tap}
              onPress={rename.start}
              hitSlop={6}
              className="flex-row items-center gap-2 self-start active:opacity-60"
            >
              <Text
                numberOfLines={2}
                className="font-display text-[24px] font-bold leading-[28px] tracking-tight text-foreground"
              >
                {run.name}
              </Text>
              <Pencil size={14} color={colors.muted} />
            </Pressable>
            <Text className="text-[13px] text-muted">
              {AGENT_STATUS_LABEL[run.status]} · since {day(run.createdAt)}
            </Text>
          </View>
        )}
      </View>

      <View className="gap-1">
        <Text className="text-[13px] font-medium text-muted">Paper money</Text>
        <Money value={book?.lastMarkUsd ?? undefined} className="text-[44px] font-semibold leading-[50px]" />
        {change !== null ? (
          <ChangeText value={change} className="text-[15px]" />
        ) : (
          <Text className="text-[15px] text-muted">—</Text>
        )}
      </View>

      <View className="flex-row items-center gap-2.5">
        <Button
          className="flex-1"
          icon={<MessageCircle size={17} color={colors.inkForeground} />}
          onPress={() => ask({ id: run.id, name: run.name })}
        >
          {`Ask ${run.name}`}
        </Button>
        <IconButton
          label="More actions"
          onPress={() => setMenu(true)}
          className="size-14 rounded-[10px] bg-panel-subtle"
        >
          <Ellipsis size={20} color={colors.foreground} />
        </IconButton>
      </View>
      {action.error ? (
        <Text className="text-[13px] text-negative">That did not work: {action.error.message}</Text>
      ) : null}

      <Sheet open={menu} onClose={() => setMenu(false)}>
        <MenuRow icon={Pencil} label="Rename" onPress={fromMenu(rename.start)} />
        {ended ? null : (
          <>
            <MenuRow
              icon={run.status === 'held' ? Play : Pause}
              label={run.status === 'held' ? 'Resume' : 'Pause'}
              onPress={fromMenu(() => action.mutate(run.status === 'held' ? 'resume' : 'pause', done))}
            />
            <MenuRow icon={Power} label="End agent" destructive onPress={fromMenu(confirmEnd)} />
          </>
        )}
      </Sheet>
    </View>
  )
}

function MenuRow({
  icon: Icon,
  label,
  destructive,
  onPress,
}: {
  icon: typeof Pencil
  label: string
  destructive?: boolean
  onPress: () => void
}) {
  const colors = useColors()
  const tint = destructive ? colors.negative : colors.foreground
  return (
    <Pressable
      accessibilityRole="button"
      onPressIn={haptic.tap}
      onPress={onPress}
      className="min-h-14 flex-row items-center gap-3.5 rounded-[14px] px-2 active:bg-default"
    >
      <Icon size={20} color={tint} />
      <Text className={destructive ? 'text-[17px] text-negative' : 'text-[17px] text-foreground'}>{label}</Text>
    </Pressable>
  )
}
