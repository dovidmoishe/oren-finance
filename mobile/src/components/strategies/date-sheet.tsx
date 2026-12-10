import { useState } from 'react'
import { Modal, Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import { dayAllowed, monthGrid, monthName, shiftMonth } from '@/lib/test-window'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** Opens on the month of `value`, or of `max` when nothing is picked yet. */
function startMonth(value: string, max?: string) {
  const anchor = value || max || new Date().toISOString().slice(0, 10)
  const [y, m] = anchor.split('-').map(Number)
  return { year: y, month: m - 1 }
}

/**
 * A month calendar in a bottom sheet for picking one day between `min` and `max`.
 * Picking a day closes it.
 */
export function DateSheet({
  open,
  title,
  value,
  min,
  max,
  onPick,
  onClose,
}: {
  open: boolean
  title: string
  value: string
  min?: string
  max?: string
  onPick: (iso: string) => void
  onClose: () => void
}) {
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const [shown, setShown] = useState(() => startMonth(value, max))
  const weeks = monthGrid(shown.year, shown.month)
  const prev = shiftMonth(shown.year, shown.month, -1)
  const next = shiftMonth(shown.year, shown.month, 1)
  // A month can be shown when any of its days can be picked.
  const lastOf = (m: { year: number; month: number }) => monthGrid(m.year, m.month).flat().filter(Boolean).at(-1) ?? ''
  const firstOf = (m: { year: number; month: number }) => monthGrid(m.year, m.month).flat().find(Boolean) ?? ''
  const canPrev = !min || lastOf(prev) >= min
  const canNext = !max || firstOf(next) <= max

  const step = (to: { year: number; month: number }) => {
    haptic.select()
    setShown(to)
  }

  return (
    <Modal visible={open} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      {open ? (
        <View className="flex-1 justify-end">
          <Animated.View
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(150)}
            className="absolute inset-0 bg-black/30"
          >
            <Pressable accessibilityLabel="Close" className="flex-1" onPress={onClose} />
          </Animated.View>
          <Animated.View
            entering={SlideInDown.duration(260)}
            exiting={SlideOutDown.duration(200)}
            style={{ paddingBottom: insets.bottom + 16 }}
            className="rounded-t-[28px] bg-background px-5 pt-3"
          >
            <View className="mb-3 h-1 w-9 self-center rounded-full bg-border" />
            <Text className="text-[13px] text-muted">{title}</Text>
            <View className="mt-1 flex-row items-center justify-between">
              <Text className="font-display text-[22px] font-bold tracking-tight text-foreground">{monthName(shown.year, shown.month)}</Text>
              <View className="flex-row gap-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                  disabled={!canPrev}
                  onPress={() => step(prev)}
                  className="size-10 items-center justify-center rounded-full active:bg-panel-subtle disabled:opacity-30"
                >
                  <ChevronLeft size={20} color={colors.foreground} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                  disabled={!canNext}
                  onPress={() => step(next)}
                  className="size-10 items-center justify-center rounded-full active:bg-panel-subtle disabled:opacity-30"
                >
                  <ChevronRight size={20} color={colors.foreground} />
                </Pressable>
              </View>
            </View>
            <View className="mt-3 flex-row">
              {WEEKDAYS.map((d, i) => (
                <Text key={i} className="flex-1 text-center text-[12px] font-semibold text-muted">
                  {d}
                </Text>
              ))}
            </View>
            <View className="mt-1 gap-1">
              {weeks.map((week, w) => (
                <View key={w} className="flex-row">
                  {week.map((iso, d) =>
                    iso ? (
                      <Day
                        key={iso}
                        iso={iso}
                        selected={iso === value}
                        enabled={dayAllowed(iso, min, max)}
                        onPress={() => {
                          haptic.select()
                          onPick(iso)
                        }}
                      />
                    ) : (
                      <View key={d} className="h-11 flex-1" />
                    ),
                  )}
                </View>
              ))}
            </View>
          </Animated.View>
        </View>
      ) : null}
    </Modal>
  )
}

function Day({
  iso,
  selected,
  enabled,
  onPress,
}: {
  iso: string
  selected: boolean
  enabled: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={iso}
      accessibilityState={{ selected, disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      className="h-11 flex-1 items-center justify-center"
    >
      <View className={cn('size-10 items-center justify-center rounded-full', selected && 'bg-foreground')}>
        <Text
          className={cn(
            'font-money text-[15px] tabular-nums',
            selected ? 'font-semibold text-background' : enabled ? 'text-foreground' : 'text-muted opacity-40',
          )}
        >
          {Number(iso.slice(8))}
        </Text>
      </View>
    </Pressable>
  )
}
