import { useEffect, useRef, useState } from 'react'
import { useAudioRecorderState } from 'expo-audio'
import { useVoice } from './use-voice'
import { Pressable, View } from 'react-native'
import { haptic } from '@/services/haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUp, AtSign, AudioLines, Square, X } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Glass } from 'oren-glass'
import { useGlassTint } from '@/components/ui/glass-theme'
import { Text, TextInput, type TextInputHandle } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useComposerDraft } from '@/store/composer-draft-store'
import { AgentChip, AgentPicker } from './agent-picker'
import { useAgentMention } from './use-agent-mention'
import type { ModelPicker as ModelPickerState } from '@/store/agent-model-queries'
import { ModelPicker } from './model-picker'

const MAX_LENGTH = 4_000
const FOCUS_AFTER_MS = 350

/**
 * Floating pill composer; the main control turns into Stop while Oren is answering.
 * "@" tags one of the user's agents, which then answers the message itself.
 */
export function Composer({
  target,
  busy,
  picker,
  onSend,
  onStop,
}: {
  target?: number
  busy: boolean
  /** The chat sends to the tagged agent itself (`sendFromChat`), so only the text comes back. */
  /** The chat model chip; left out while loading or when one model is offered. */
  picker?: ModelPickerState
  onSend: (text: string) => void
  onStop: () => void
}) {
  const glass = useGlassTint()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [text, setText] = useState('')
  const voice = useVoice(setText)
  const cancelVoice = voice.cancel
  const hasText = text.trim().length > 0
  const input = useRef<TextInputHandle>(null)
  const mention = useAgentMention(text, setText)
  const placeholder = mention.tagged ? `Ask ${mention.tagged.name}` : 'Message Oren'

  // Another screen handed over a starting line ("Buy "): take it once and open the keyboard.
  // A subscription, so a composer that is already mounted (the drawer keeps screens alive) sees it too.
  useEffect(() => {
    const take = ({ draft, clear }: ReturnType<typeof useComposerDraft.getState>) => {
      if (draft === null) return
      cancelVoice()
      clear()
      setText(draft)
      // After the screen change settles: focusing mid-transition leaves the keyboard closed.
      setTimeout(() => input.current?.focus(), FOCUS_AFTER_MS)
    }
    // And once after mount, for a draft set before this composer existed.
    queueMicrotask(() => take(useComposerDraft.getState()))
    return useComposerDraft.subscribe(take)
  }, [cancelVoice])

  const send = () => {
    if (!hasText || busy) return
    onSend(text)
    setText('')
    // The tag stays, so a back-and-forth keeps going to that agent until the chip is removed.
    mention.close()
  }

  return (
    <View className="px-3 pt-1.5" style={{ paddingBottom: insets.bottom + 8 }}>
      {mention.picker.open ? <AgentPicker agents={mention.picker.matches} onPick={mention.pick} /> : null}
      {mention.tagged ? (
        <View className="mb-1.5 px-1">
          <AgentChip agent={mention.tagged} onRemove={mention.remove} />
        </View>
      ) : null}
      <Glass
        target={target}
        radius={24}
        blur={4}
        refraction={16}
        tint={glass.tint}
        edge={glass.edge}
        elevation={glass.elevation}
        rim={glass.rim}
        className={cn('flex-row items-end gap-1 py-1 pr-1', mention.available ? 'pl-1' : 'pl-4')}
      >
        {voice.phase !== 'idle' ? (
          <>
            <ControlButton label="Cancel voice input" onPress={voice.cancel}>
              <X size={18} color={colors.foreground} />
            </ControlButton>
            {voice.phase === 'recording' ? (
              <>
                <VoiceMeter recorder={voice.recorder} />
                <ControlButton label="Stop and transcribe" onPress={voice.stop} filled>
                  <Square size={12} color={colors.inkForeground} fill={colors.inkForeground} />
                </ControlButton>
              </>
            ) : (
              <Text accessibilityLiveRegion="polite" className="flex-1 self-center text-muted">
                {voice.phase === 'starting' ? 'Starting microphone…' : 'Transcribing…'}
              </Text>
            )}
          </>
        ) : (
          <>
            {mention.available ? (
              <ControlButton label="Tag an agent" onPress={mention.toggle}>
                <AtSign size={17} color={colors.foreground} />
              </ControlButton>
            ) : null}
            <View className="flex-1 justify-center">
              {/* Drawn here rather than as the input's placeholder: Android keeps a multiline
              placeholder's old width after the row's layout changes, so it showed as one
              clipped letter ("A", "M"). */}
              {text ? null : (
                <Text
                  pointerEvents="none"
                  numberOfLines={1}
                  className="absolute inset-x-0 text-[16px] text-muted"
                  importantForAccessibility="no"
                >
                  {placeholder}
                </Text>
              )}
              <TextInput
                ref={input}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={MAX_LENGTH}
                className="max-h-36 min-h-10 py-2 text-[16px] text-foreground"
                accessibilityLabel={placeholder}
              />
            </View>
            {picker ? <ModelPicker picker={picker} /> : null}
            {busy ? (
              <ControlButton label="Stop" onPress={onStop} filled>
                <Square size={11} color={colors.inkForeground} fill={colors.inkForeground} />
              </ControlButton>
            ) : hasText ? (
              <ControlButton label="Send" onPress={send} filled>
                <ArrowUp size={18} color={colors.inkForeground} strokeWidth={2.5} />
              </ControlButton>
            ) : (
              <ControlButton
                label="Voice"
                onPress={() => {
                  mention.close()
                  void voice.start()
                }}
              >
                <AudioLines size={18} color={colors.foreground} />
              </ControlButton>
            )}
          </>
        )}
      </Glass>
    </View>
  )
}

function ControlButton({
  label,
  onPress,
  filled,
  children,
}: {
  label: string
  onPress?: () => void
  filled?: boolean
  children: React.ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onPressIn={onPress ? haptic.tap : undefined}
      hitSlop={6}
      className={cn(
        'size-9 items-center justify-center rounded-full active:opacity-70',
        filled ? 'bg-ink' : 'bg-default',
      )}
    >
      {children}
    </Pressable>
  )
}

function VoiceMeter({ recorder }: { recorder: ReturnType<typeof useVoice>['recorder'] }) {
  const { durationMillis, metering } = useAudioRecorderState(recorder, 100)
  const seconds = Math.floor(durationMillis / 1000)
  const level = Math.max(0, Math.min(1, 1 + (metering ?? -60) / 60))
  return (
    <View className="flex-1 flex-row items-center gap-3 self-center">
      <Text className="text-foreground tabular-nums">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
      </Text>
      <View className="flex-1 flex-row items-center justify-center gap-1">
        {[10, 18, 12, 25, 20, 14, 24, 12, 18, 10].map((height, index) => (
          <View key={index} className="w-1 rounded-full bg-foreground" style={{ height: 3 + height * level }} />
        ))}
      </View>
    </View>
  )
}
