import { useEffect, useRef, useState } from 'react'
import { Keyboard, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import Animated, { ZoomIn } from 'react-native-reanimated'
import { Check, ChevronsUpDown } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Sheet } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import type { ModelPicker as ModelPickerState } from '@/store/agent-model-queries'
import type { AgentModelOption } from '@/types'
import { ModelMark } from './model-mark'

/** Long enough to see the check land on the new model before the sheet slides away. */
const CLOSE_AFTER_MS = 220

/** The chat model chip in the composer; tapping it opens the models in a sheet. */
export function ModelPicker({ picker }: { picker: ModelPickerState }) {
  const colors = useColors()
  const { height } = useWindowDimensions()
  const [open, setOpen] = useState(false)
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)
  const { current, allowance } = picker

  useEffect(() => () => clearTimeout(closing.current), [])

  const show = () => {
    // The sheet sits under an open keyboard; close it first.
    Keyboard.dismiss()
    picker.refresh()
    setOpen(true)
  }

  const choose = (id: string) => {
    clearTimeout(closing.current)
    if (id === current.id) return setOpen(false)
    haptic.select()
    picker.select(id)
    closing.current = setTimeout(() => setOpen(false), CLOSE_AFTER_MS)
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
        className="h-9 flex-row items-center gap-1.5 rounded-full pl-2 pr-1.5 active:bg-default"
      >
        <ModelMark provider={current.provider} size={14} />
        <Text className="max-w-24 text-[13px] font-semibold text-foreground" numberOfLines={1}>
          {current.label}
        </Text>
        <ChevronsUpDown size={12} color={colors.muted} strokeWidth={2.25} />
      </Pressable>

      <Sheet open={open} onClose={() => setOpen(false)}>
        <View className="flex-row items-baseline justify-between px-1">
          <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">Model</Text>
          {allowance ? (
            <Text className="text-[13px] tabular-nums text-muted">
              <Text className="font-semibold text-foreground">{allowance.remaining}</Text> of {allowance.limit} left
              today
            </Text>
          ) : null}
        </View>
        {allowance ? <AllowanceBar remaining={allowance.remaining} limit={allowance.limit} /> : null}

        {/* The server can offer a dozen models; past about half the screen the list scrolls. */}
        <ScrollView
          className="mt-4 overflow-hidden rounded-[22px] bg-panel-subtle"
          style={{ maxHeight: height * 0.55 }}
          accessibilityRole="radiogroup"
        >
          {picker.models.map((model, index) => (
            <ModelRow
              key={model.id}
              model={model}
              selected={model.id === current.id}
              divider={index > 0}
              onPress={() => choose(model.id)}
            />
          ))}
        </ScrollView>

        {picker.saveFailed ? (
          <Text className="mt-3 px-1 text-[12px] text-danger" accessibilityRole="alert">
            Couldn&apos;t save your model choice. It still applies to this chat.
          </Text>
        ) : (
          <Text className="mt-3 px-1 text-[12px] text-muted">
            Larger models use more of your daily message allowance.
          </Text>
        )}
      </Sheet>
    </>
  )
}

function ModelRow({
  model,
  selected,
  divider,
  onPress,
}: {
  model: AgentModelOption
  selected: boolean
  divider: boolean
  onPress: () => void
}) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${model.label} by ${model.providerName}, counts as ${costLabel(model.weight)}`}
      onPress={onPress}
      className="active:bg-default"
    >
      {/* The hairline starts past the mark, as in a grouped settings list. */}
      {divider ? <View className="ml-[60px] h-px bg-border" /> : null}
      <View className="min-h-[60px] flex-row items-center gap-3 px-3.5 py-2.5">
        <View className="size-9 items-center justify-center rounded-full bg-background">
          <ModelMark provider={model.provider} size={17} />
        </View>
        <View className="flex-1">
          <Text className="text-[16px] font-semibold text-foreground" numberOfLines={1}>
            {model.label}
          </Text>
          <Text className="text-[12px] tabular-nums text-muted" numberOfLines={1}>
            {model.providerName} · Counts as {costLabel(model.weight)}
          </Text>
        </View>
        <View
          className={cn(
            'size-[22px] items-center justify-center rounded-full',
            selected ? 'bg-ink' : 'border-[1.5px] border-border-strong',
          )}
        >
          {selected ? (
            <Animated.View entering={ZoomIn.duration(160)}>
              <Check size={13} color={colors.inkForeground} strokeWidth={3} />
            </Animated.View>
          ) : null}
        </View>
      </View>
    </Pressable>
  )
}

/** How much of today's allowance is left, as a thin bar under the heading. */
function AllowanceBar({ remaining, limit }: { remaining: number; limit: number }) {
  const share = limit > 0 ? Math.min(1, remaining / limit) : 0
  return (
    <View className="mx-1 mt-2.5 h-1 overflow-hidden rounded-full bg-default" accessibilityElementsHidden>
      <View className="h-full rounded-full bg-foreground" style={{ width: `${share * 100}%` }} />
    </View>
  )
}

const costLabel = (weight: number) => `${weight} ${weight === 1 ? 'message' : 'messages'}`
