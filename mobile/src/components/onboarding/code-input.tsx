import { useRef, useState, type ComponentRef } from 'react'
import { Pressable, TextInput as NativeTextInput, View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'

const LENGTH = 6

/**
 * Six boxes over one hidden input, so iOS one-time-code autofill and Android SMS/email
 * code suggestions work. Calls `onComplete` once all six digits are in.
 */
export function CodeInput({
  value,
  onChange,
  onComplete,
  error,
  disabled,
}: {
  value: string
  onChange: (code: string) => void
  onComplete: (code: string) => void
  error?: boolean
  disabled?: boolean
}) {
  const input = useRef<ComponentRef<typeof NativeTextInput>>(null)
  const [focused, setFocused] = useState(true)

  return (
    <Pressable
      onPress={() => input.current?.focus()}
      accessibilityLabel="Verification code"
      accessibilityHint="Six digits"
    >
      <View className="flex-row justify-between gap-2">
        {Array.from({ length: LENGTH }, (_, i) => {
          const active = focused && !disabled && i === Math.min(value.length, LENGTH - 1)
          return (
            <View
              key={i}
              className={cn(
                'h-[58px] flex-1 items-center justify-center rounded-[14px] border-[1.5px]',
                value[i] ? 'bg-background' : 'bg-panel-subtle',
                error
                  ? 'border-negative'
                  : active
                    ? 'border-brand'
                    : value[i]
                      ? 'border-border-strong'
                      : 'border-transparent',
              )}
            >
              <Text className="font-money text-[26px] font-semibold text-foreground">{value[i] ?? ''}</Text>
            </View>
          )
        })}
      </View>
      <NativeTextInput
        ref={input}
        value={value}
        autoFocus
        editable={!disabled}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, '').slice(0, LENGTH)
          onChange(digits)
          if (digits.length === LENGTH) onComplete(digits)
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={LENGTH}
        caretHidden
        className="absolute size-px opacity-0"
      />
    </Pressable>
  )
}
