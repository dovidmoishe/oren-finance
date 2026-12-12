import { Pressable, View } from 'react-native'
import type { ReactNode } from 'react'
import { cn } from 'heroui-native/utils'
import { haptic } from '@/services/haptics'

/** White card with a hairline ring and 24px corners (brand: cards 24px). */
export function Card({
  children,
  onPress,
  className,
}: {
  children: ReactNode
  onPress?: () => void
  className?: string
}) {
  const base = cn('overflow-hidden rounded-[24px] border border-border bg-panel', className)
  if (!onPress) return <View className={base}>{children}</View>
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={haptic.tap}
      className={cn(base, 'active:opacity-80')}
    >
      {children}
    </Pressable>
  )
}
