import { ActivityIndicator, Pressable } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useUniwind } from 'uniwind'
import type { ReactNode } from 'react'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import {
  BUTTON_PRESS,
  BUTTON_RADIUS,
  boxShadow,
  buttonSurface,
  type ButtonShape,
  type ButtonVariant,
} from '@/lib/button-surface'
import { haptic } from '@/services/haptics'
import { useColors } from './use-colors'

/** The web's variants; `primary` is the ink button, `secondary` the raised white one. */
type Variant = Extract<ButtonVariant, 'primary' | 'secondary' | 'ghost' | 'danger'>

const labels: Record<Variant, string> = {
  primary: 'text-ink-foreground',
  secondary: 'text-foreground',
  ghost: 'text-muted',
  danger: 'text-white',
}

const press = { duration: BUTTON_PRESS.durationMs, easing: Easing.bezier(...BUTTON_PRESS.easing) }

/**
 * Oren's button, drawn from the same description as the web Button (`button-surface.ts`):
 * 10px corners, a hairline ring and small drop, a soft shade on filled buttons, a small press.
 */
export function Button({
  children,
  onPress,
  variant = 'primary',
  shape = 'rounded',
  loading,
  disabled,
  icon,
  size = 'lg',
  className,
}: {
  children: ReactNode
  onPress?: () => void
  variant?: Variant
  shape?: ButtonShape
  loading?: boolean
  disabled?: boolean
  icon?: ReactNode
  /** `sm` for actions inside cards. */
  size?: 'sm' | 'lg'
  className?: string
}) {
  const colors = useColors()
  const { theme } = useUniwind()
  const surface = buttonSurface(variant, { ...colors, dark: theme === 'dark' })
  const scale = useSharedValue(1)
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }))
  const inactive = disabled || loading

  return (
    <Animated.View style={pressed} className={cn(inactive && 'opacity-60', className)}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: inactive, busy: loading }}
        disabled={inactive}
        onPress={onPress}
        onPressIn={() => {
          haptic.tap()
          scale.set(withTiming(BUTTON_PRESS.scale, press))
        }}
        onPressOut={() => scale.set(withTiming(1, press))}
        className={cn('flex-row items-center justify-center gap-2', size === 'sm' ? 'h-10 px-4' : 'h-14 px-5')}
        // Theme colors and the shared shading are runtime values, so they go in `style`.
        style={{
          borderRadius: BUTTON_RADIUS[shape],
          backgroundColor: surface.fill,
          experimental_backgroundImage: surface.shade
            ? `linear-gradient(to bottom, ${surface.shade.top}, ${surface.shade.bottom})`
            : undefined,
          boxShadow: boxShadow(surface.shadows),
        }}
      >
        {loading ? <ActivityIndicator color={spinnerColor(variant, colors)} /> : icon}
        <Text
          className={cn(
            'font-medium tracking-[-0.16px]',
            size === 'sm' ? 'text-[14px]' : 'text-[16px]',
            labels[variant],
          )}
        >
          {children}
        </Text>
      </Pressable>
    </Animated.View>
  )
}

function spinnerColor(variant: Variant, colors: ReturnType<typeof useColors>) {
  if (variant === 'primary') return colors.inkForeground
  if (variant === 'danger') return '#ffffff'
  return colors.foreground
}
