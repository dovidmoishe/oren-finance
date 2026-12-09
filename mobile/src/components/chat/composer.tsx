import { useState } from 'react'
import { Pressable, View } from 'react-native'
import * as Haptics from 'expo-haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ArrowUp, AudioLines, Square } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Glass } from 'oren-glass'
import { useGlassTint } from '@/components/ui/glass-theme'
import { TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'

const MAX_LENGTH = 4_000

/** Floating pill composer; the main control turns into Stop while Oren is answering. */
export function Composer({
  target,
  busy,
  onSend,
  onStop,
}: {
  target?: number
  busy: boolean
  onSend: (text: string) => void
  onStop: () => void
}) {
  const glass = useGlassTint()
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [text, setText] = useState('')
  const hasText = text.trim().length > 0

  const send = () => {
    if (!hasText || busy) return
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
    onSend(text)
    setText('')
  }

  return (
    <View className="px-3 pt-1.5" style={{ paddingBottom: insets.bottom + 8 }}>
      <Glass
        target={target}
        radius={24}
        blur={4}
        refraction={16}
        tint={glass.tint}
        edge={glass.edge}
        elevation={glass.elevation}
        rim={glass.rim}
        className="flex-row items-end gap-1 py-1 pl-4 pr-1"
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message Oren"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={MAX_LENGTH}
          className="max-h-36 min-h-10 flex-1 py-2 text-[16px] text-foreground"
          accessibilityLabel="Message Oren"
        />
        {busy ? (
          <ControlButton label="Stop" onPress={onStop} filled>
            <Square size={11} color={colors.inkForeground} fill={colors.inkForeground} />
          </ControlButton>
        ) : hasText ? (
          <ControlButton label="Send" onPress={send} filled>
            <ArrowUp size={18} color={colors.inkForeground} strokeWidth={2.5} />
          </ControlButton>
        ) : (
          // TODO: voice input via expo-speech-recognition
          <ControlButton label="Voice">
            <AudioLines size={18} color={colors.foreground} />
          </ControlButton>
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
