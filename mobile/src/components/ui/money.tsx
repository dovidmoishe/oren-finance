import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { splitUsd } from '@/lib/format'

/** A dollar amount in Geist with the cents drawn quieter, so the whole number reads first. */
export function Money({ value, className }: { value?: number; className?: string }) {
  const { whole, cents } = splitUsd(value)
  const colors = useColors()
  return (
    <Text className={cn('font-money tabular-nums tracking-tight text-foreground', className)}>
      {whole}
      {/* Nested text does not pick up a color class, so the quiet tone is passed as a style. */}
      {cents ? <Text style={{ color: colors.muted, opacity: 0.6 }}>{cents}</Text> : null}
    </Text>
  )
}
