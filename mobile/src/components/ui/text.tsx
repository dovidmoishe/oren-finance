import type { ComponentRef, Ref } from 'react'
import { Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from 'react-native'
import { cn } from 'heroui-native/utils'

/**
 * React Native has no inherited default font, so every label goes through here.
 * Familjen Grotesk by default; pass `font-display` for headings (Cabinet Grotesk)
 * or `font-money` for prices and amounts (Geist, as on the web).
 */
export function Text({ className, ...props }: TextProps) {
  return <NativeText className={withFont(className)} {...props} />
}

export type TextInputHandle = ComponentRef<typeof NativeTextInput>

export function TextInput({ className, ref, ...props }: TextInputProps & { ref?: Ref<TextInputHandle> }) {
  return <NativeTextInput ref={ref} className={withFont(className)} {...props} />
}

function withFont(className?: string) {
  return /\bfont-(money|display)\b/.test(className ?? '') ? className : cn('font-sans', className)
}
