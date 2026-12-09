import { ActivityIndicator, Pressable } from 'react-native'
import { Text } from '@/components/ui/text'
import type { ReactNode } from 'react'
import { cn } from 'heroui-native/utils'
import { useColors } from './use-colors'

/** `outline`: white with a hairline ring, the brand's secondary button. */
type Variant = 'primary' | 'secondary' | 'ghost' | 'outline'

const containers: Record<Variant, string> = {
  primary: 'bg-ink',
  secondary: 'bg-panel-subtle',
  ghost: 'bg-transparent',
  outline: 'border border-border-strong bg-background',
}
const labels: Record<Variant, string> = {
  primary: 'text-ink-foreground',
  secondary: 'text-foreground',
  ghost: 'text-foreground',
  outline: 'text-foreground',
}

export function Button({
  children,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  icon,
  size = 'lg',
  className,
}: {
  children: ReactNode
  onPress?: () => void
  variant?: Variant
  loading?: boolean
  disabled?: boolean
  icon?: ReactNode
  /** `sm` for actions inside cards. */
  size?: 'sm' | 'lg'
  className?: string
}) {
  const colors = useColors()
  const inactive = disabled || loading
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      className={cn(
        'flex-row items-center justify-center gap-2 rounded-full active:opacity-80',
        size === 'sm' ? 'h-10 px-4' : 'h-14 px-5',
        containers[variant],
        inactive && 'opacity-50',
        className,
      )}
    >
      {loading ? <ActivityIndicator color={spinnerColor(variant, colors)} /> : icon}
      <Text className={cn(size === 'sm' ? 'text-[14px] font-semibold' : 'text-[16px] font-semibold', labels[variant])}>
        {children}
      </Text>
    </Pressable>
  )
}

function spinnerColor(variant: Variant, colors: ReturnType<typeof useColors>) {
  if (variant === 'primary') return colors.inkForeground
  return colors.foreground
}
