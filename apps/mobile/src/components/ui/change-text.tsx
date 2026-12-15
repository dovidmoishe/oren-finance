import { Text } from '@/components/ui/text'
import { cn } from 'heroui-native/utils'
import { formatPct } from '@/lib/format'

export function ChangeText({ value, className }: { value?: number; className?: string }) {
  const tone = value === undefined ? 'text-muted' : value >= 0 ? 'text-positive' : 'text-negative'
  return <Text className={cn('font-medium font-money tabular-nums', tone, className)}>{formatPct(value)}</Text>
}
