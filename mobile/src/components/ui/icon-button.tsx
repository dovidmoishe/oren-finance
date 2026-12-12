import { Pressable } from 'react-native'
import type { ReactNode } from 'react'
import { cn } from 'heroui-native/utils'
import { haptic } from '@/services/haptics'

export function IconButton({
  label,
  onPress,
  children,
  className,
}: {
  label: string
  onPress?: () => void
  children: ReactNode
  className?: string
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      onPressIn={onPress ? haptic.tap : undefined}
      className={cn('size-10 items-center justify-center rounded-full active:bg-default', className)}
    >
      {children}
    </Pressable>
  )
}
