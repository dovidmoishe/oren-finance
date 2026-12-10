import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { CalendarDays } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import { CUSTOM_PERIOD, dayLabel, periodChip, type TestWindow } from '@/lib/test-window'
import type { TestPeriodOption } from '@/types/strategies'
import { DateSheet } from './date-sheet'

/** The test window: the presets the API serves, or two dates when Custom is chosen. */
export function TestWindowPicker({
  periods,
  value,
  onChange,
}: {
  periods: TestPeriodOption[]
  value: TestWindow
  onChange: (next: TestWindow) => void
}) {
  const today = new Date().toISOString().slice(0, 10)
  const [editing, setEditing] = useState<'from' | 'to' | null>(null)
  const options = [...periods.map((p) => ({ id: p.id, label: periodChip(p) })), { id: CUSTOM_PERIOD, label: 'Custom' }]

  return (
    <View className="gap-2">
      <View accessibilityRole="tablist" className="flex-row rounded-full bg-panel-subtle p-1">
        {options.map((o) => {
          const on = o.id === value.period
          return (
            <Pressable
              key={o.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (!on) haptic.select()
                onChange({ ...value, period: o.id })
              }}
              className={cn('flex-1 items-center rounded-full py-2', on && 'bg-background')}
            >
              <Text className={cn('text-[13px] font-semibold', on ? 'text-foreground' : 'text-muted')}>{o.label}</Text>
            </Pressable>
          )
        })}
      </View>

      {value.period === CUSTOM_PERIOD ? (
        <View className="flex-row gap-2">
          <DateField label="From" value={value.from} onPress={() => setEditing('from')} />
          <DateField label="To" value={value.to} onPress={() => setEditing('to')} />
        </View>
      ) : null}

      <DateSheet
        // Remounts per field so each opens on its own month.
        key={editing ?? 'closed'}
        open={editing !== null}
        title={editing === 'from' ? 'Test from' : 'Test to'}
        value={editing === 'from' ? value.from : value.to}
        min={editing === 'to' ? value.from || undefined : undefined}
        max={editing === 'from' ? value.to || today : today}
        onPick={(iso) => {
          onChange({ ...value, [editing === 'from' ? 'from' : 'to']: iso })
          setEditing(null)
        }}
        onClose={() => setEditing(null)}
      />
    </View>
  )
}

function DateField({ label, value, onPress }: { label: string; value: string; onPress: () => void }) {
  const colors = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ? dayLabel(value) : 'not set'}`}
      onPressIn={haptic.tap}
      onPress={onPress}
      className="flex-1 flex-row items-center gap-2.5 rounded-[14px] border border-border bg-panel px-3.5 py-2.5 active:opacity-70"
    >
      <CalendarDays size={16} color={colors.muted} />
      <View className="flex-1">
        <Text className="text-[12px] text-muted">{label}</Text>
        <Text className={cn('font-money text-[15px] tabular-nums', value ? 'text-foreground' : 'text-muted')}>
          {value ? dayLabel(value) : 'Pick a date'}
        </Text>
      </View>
    </Pressable>
  )
}
