import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ArrowUp } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

/** One box to describe a new agent in plain words, sent like a chat message; Oren drafts its playbook. */
export function DescribeAgent({ onSubmit }: { onSubmit: (text: string) => void }) {
  const colors = useColors()
  const [text, setText] = useState('')
  const ready = text.trim().length > 0
  const submit = () => {
    if (!ready) return
    onSubmit(text)
    setText('')
  }
  return (
    <View className="rounded-[24px] bg-panel-subtle p-2">
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Hold QQQ while it closes above its 200-day average, cash otherwise"
        placeholderTextColor={colors.muted}
        multiline
        maxLength={1_000}
        accessibilityLabel="Describe a new agent"
        className="min-h-[72px] px-2.5 pt-2 text-[16px] leading-[22px] text-foreground"
        style={{ textAlignVertical: 'top' }}
      />
      <View className="flex-row items-center gap-3 pl-2.5">
        <Text className="flex-1 text-[13px] text-muted">Oren drafts the rules for you to approve.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ask Oren to build it"
          accessibilityState={{ disabled: !ready }}
          disabled={!ready}
          onPressIn={haptic.tap}
          onPress={submit}
          className={cn(
            'size-9 items-center justify-center rounded-full bg-ink active:opacity-70',
            !ready && 'opacity-25',
          )}
        >
          <ArrowUp size={18} strokeWidth={2.25} color={colors.inkForeground} />
        </Pressable>
      </View>
    </View>
  )
}
