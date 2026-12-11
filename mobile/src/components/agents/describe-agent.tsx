import { useState } from 'react'
import { View } from 'react-native'
import { Button } from '@/components/ui/button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'

/** One box to describe a new agent in plain words; Oren drafts its playbook in chat. */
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
    <View className="gap-3 rounded-[24px] border border-border bg-panel p-4">
      <Text className="text-[16px] font-semibold text-foreground">Describe a new agent</Text>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="Hold QQQ while it closes above its 200-day average, cash otherwise"
        placeholderTextColor={colors.muted}
        multiline
        maxLength={1_000}
        accessibilityLabel="Describe a new agent"
        className="min-h-20 rounded-[14px] bg-panel-subtle px-3 py-2.5 text-[15px] leading-[21px] text-foreground"
        style={{ textAlignVertical: 'top' }}
      />
      <Button size="sm" disabled={!ready} onPress={submit}>
        Ask Oren to build it
      </Button>
    </View>
  )
}
