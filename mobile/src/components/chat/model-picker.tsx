import { useState } from 'react'
import { Keyboard, Pressable, View } from 'react-native'
import { Check, ChevronDown } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Sheet } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import type { ModelPicker as ModelPickerState } from '@/store/agent-model-queries'
import { ModelMark } from './model-mark'

/** The chat model chip in the composer; tapping it opens the list of models in a sheet. */
export function ModelPicker({ picker }: { picker: ModelPickerState }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  const { current } = picker

  const show = () => {
    // The sheet sits under an open keyboard; close it first.
    Keyboard.dismiss()
    picker.refresh()
    setOpen(true)
  }

  const choose = (id: string) => {
    if (id !== current.id) {
      haptic.select()
      picker.select(id)
    }
    setOpen(false)
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Chat model: ${current.label}`}
        accessibilityHint="Opens the list of chat models"
        onPress={show}
        onPressIn={haptic.tap}
        hitSlop={4}
        className="h-9 flex-row items-center gap-1 rounded-full px-2 active:bg-panel-subtle"
      >
        <ModelMark provider={current.provider} size={13} />
        <Text className="max-w-24 text-[13px] font-medium text-muted" numberOfLines={1}>
          {current.label}
        </Text>
        <ChevronDown size={13} color={colors.muted} strokeWidth={2} />
      </Pressable>

      <Sheet open={open} onClose={() => setOpen(false)}>
        <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">Model</Text>
        <Text className="mt-0.5 text-[13px] text-muted">
          Larger models use more of your daily message allowance.
        </Text>
        <View className="mt-4 gap-1" accessibilityRole="radiogroup">
          {picker.models.map((model) => {
            const selected = model.id === current.id
            return (
              <Pressable
                key={model.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => choose(model.id)}
                className={cn(
                  'min-h-14 flex-row items-center gap-3 rounded-[18px] px-4 py-2.5 active:bg-panel-subtle',
                  selected && 'bg-panel-subtle',
                )}
              >
                <ModelMark provider={model.provider} size={18} />
                <View className="flex-1">
                  <Text className="text-[16px] font-semibold text-foreground">{model.label}</Text>
                  <Text className="text-[12px] tabular-nums text-muted">
                    Counts as {model.weight} {model.weight === 1 ? 'message' : 'messages'}
                  </Text>
                </View>
                {selected ? <Check size={18} color={colors.foreground} strokeWidth={2.5} /> : null}
              </Pressable>
            )
          })}
        </View>
        {picker.allowance ? (
          <Text className="mt-3 px-4 text-[12px] tabular-nums text-muted">
            {picker.allowance.remaining} of {picker.allowance.limit} messages left today
          </Text>
        ) : null}
        {picker.saveFailed ? (
          <Text className="mt-1 px-4 text-[12px] text-danger" accessibilityRole="alert">
            Couldn&apos;t save your model choice. It still applies to this chat.
          </Text>
        ) : null}
      </Sheet>
    </>
  )
}
