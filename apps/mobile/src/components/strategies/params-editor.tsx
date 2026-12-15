import { Pressable, TextInput, View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { haptic } from '@/services/haptics'
import type { ParamSchema, Params } from '@/types/strategies'
import { NumberField } from './number-field'

/** A strategy's settings, each only within the range its schema allows. */
export function ParamsEditor({
  schema,
  value,
  onChange,
  disabled,
}: {
  schema: ParamSchema
  value: Params
  onChange: (next: Params) => void
  disabled?: boolean
}) {
  const entries = Object.entries(schema)
  if (!entries.length) return <Text className="text-[15px] text-muted">This strategy has no settings to change.</Text>
  const set = (name: string, next: number | string) => onChange({ ...value, [name]: next })

  return (
    <View className="gap-4">
      {entries.map(([name, spec]) => {
        if (spec.type === 'enum')
          return (
            <View key={name} className="gap-1.5">
              <Text className="text-[15px] text-foreground">{spec.label}</Text>
              <View className="flex-row flex-wrap gap-2">
                {spec.options.map((option) => {
                  const selected = (value[name] ?? spec.default) === option
                  return (
                    <Pressable
                      key={option}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected, disabled }}
                      disabled={disabled}
                      onPress={() => {
                        if (!selected) haptic.select()
                        set(name, option)
                      }}
                      className={cn(
                        'rounded-full border px-3.5 py-2',
                        selected ? 'border-ink bg-ink' : 'border-border bg-panel',
                      )}
                    >
                      <Text
                        className={cn('text-[14px] font-medium', selected ? 'text-ink-foreground' : 'text-foreground')}
                      >
                        {option}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
          )
        if (spec.type === 'asset')
          return (
            <View key={name} className="gap-1.5">
              <Text className="text-[15px] text-foreground">{spec.label}</Text>
              <TextInput
                accessibilityLabel={spec.label}
                editable={!disabled}
                autoCapitalize="characters"
                autoCorrect={false}
                value={String(value[name] ?? spec.default)}
                onChangeText={(text) => set(name, text.toUpperCase())}
                className="h-12 rounded-[14px] border border-border bg-panel px-4 font-money text-[17px] font-semibold text-foreground"
              />
            </View>
          )
        const step = spec.step ?? (spec.type === 'integer' ? 1 : Math.max((spec.max - spec.min) / 20, 0.01))
        return (
          <NumberField
            key={name}
            label={spec.label}
            hint={`${spec.min} to ${spec.max}`}
            value={Number(value[name] ?? spec.default)}
            min={spec.min}
            max={spec.max}
            step={step}
            disabled={disabled}
            onChange={(next) => set(name, next)}
          />
        )
      })}
    </View>
  )
}
