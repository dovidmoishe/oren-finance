import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { ArrowUp } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

/** Starting points that fill the box: plain rules, no outcomes promised. */
const IDEAS = [
  { label: 'QQQ above its 200-day', text: 'Hold QQQ while it closes above its 200-day average, cash otherwise' },
  { label: '60/40 SPY and cash', text: 'Keep 60% in SPY and 40% in cash, rebalanced monthly' },
  { label: 'Chips while they trend', text: 'Own NVDA and AAPL only while both trend up' },
]

/**
 * Describe a new agent in plain words, sent like a chat message; Oren drafts its playbook. A few
 * starting points fill the box, so a first agent is a tap away.
 */
export function DescribeAgent({ onSubmit, autoFocus }: { onSubmit: (text: string) => void; autoFocus?: boolean }) {
  const colors = useColors()
  const [text, setText] = useState('')
  const ready = text.trim().length > 0
  const submit = () => {
    if (!ready) return
    onSubmit(text)
    setText('')
  }
  return (
    <View className="gap-3">
      <View className="rounded-[24px] border border-border bg-panel p-2">
        <TextInput
          value={text}
          onChangeText={setText}
          autoFocus={autoFocus}
          placeholder="What should it hold, and when?"
          placeholderTextColor={colors.muted}
          multiline
          maxLength={1_000}
          accessibilityLabel="Describe a new agent"
          className="min-h-[84px] px-2.5 pt-2 text-[17px] leading-[23px] text-foreground"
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
              'size-10 items-center justify-center rounded-full bg-ink active:opacity-70',
              !ready && 'opacity-25',
            )}
          >
            <ArrowUp size={19} strokeWidth={2.25} color={colors.inkForeground} />
          </Pressable>
        </View>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // Bleeds past the screen's 20pt margin so the row scrolls to the edge instead of clipping.
        className="-mx-5"
        contentContainerClassName="gap-2 px-5"
      >
        {IDEAS.map((idea) => (
          <Pressable
            key={idea.label}
            accessibilityRole="button"
            accessibilityHint="Fills the description"
            onPress={() => {
              haptic.select()
              setText(idea.text)
            }}
            className="h-9 justify-center rounded-full bg-panel-subtle px-3.5 active:opacity-60"
          >
            <Text className="text-[13px] font-medium text-foreground">{idea.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}
