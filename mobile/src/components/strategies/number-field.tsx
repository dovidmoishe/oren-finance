import { useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { Minus, Plus } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'

/**
 * A labelled number with − and + steppers and a field to type into. Steps stop at the range;
 * typed values are kept as typed and checked by the screen before anything is sent.
 */
export function NumberField({
  label,
  hint,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (next: number) => void
  disabled?: boolean
}) {
  const colors = useColors()
  const [draft, setDraft] = useState<string | null>(null)
  const shown = draft ?? String(value)

  const nudge = (dir: 1 | -1) => {
    const next = Number(Math.min(max, Math.max(min, value + dir * step)).toFixed(6))
    if (next === value) return haptic.edge()
    haptic.select()
    setDraft(null)
    onChange(next)
  }

  return (
    <View className="gap-1.5">
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="flex-1 text-[15px] text-foreground">{label}</Text>
        {hint ? <Text className="text-[12px] text-muted">{hint}</Text> : null}
      </View>
      <View
        className={cn(
          'h-12 flex-row items-center rounded-[14px] border border-border bg-panel',
          disabled && 'opacity-60',
        )}
      >
        <Stepper label={`Less ${label}`} disabled={disabled || value <= min} onPress={() => nudge(-1)}>
          <Minus size={16} color={colors.foreground} />
        </Stepper>
        <View className="flex-1 flex-row items-center justify-center gap-1">
          <TextInput
            accessibilityLabel={label}
            editable={!disabled}
            value={shown}
            keyboardType="decimal-pad"
            selectTextOnFocus
            onChangeText={(text) => {
              setDraft(text)
              const parsed = Number(text.replace(',', '.'))
              if (text.trim() !== '' && Number.isFinite(parsed)) onChange(parsed)
            }}
            onBlur={() => setDraft(null)}
            className="min-w-12 text-center font-money text-[17px] font-semibold tabular-nums text-foreground"
          />
          {unit ? <Text className="text-[14px] text-muted">{unit}</Text> : null}
        </View>
        <Stepper label={`More ${label}`} disabled={disabled || value >= max} onPress={() => nudge(1)}>
          <Plus size={16} color={colors.foreground} />
        </Stepper>
      </View>
    </View>
  )
}

function Stepper({
  label,
  disabled,
  onPress,
  children,
}: {
  label: string
  disabled?: boolean
  onPress: () => void
  children: React.ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      className={cn('h-full w-12 items-center justify-center active:opacity-50', disabled && 'opacity-30')}
    >
      {children}
    </Pressable>
  )
}
