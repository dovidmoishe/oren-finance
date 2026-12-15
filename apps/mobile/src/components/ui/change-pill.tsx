import { View } from 'react-native'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { formatPct } from '@/lib/format'
import { Text } from './text'
import { useColors } from './use-colors'

/** Colored change badge: green up, red down. */
export function ChangePill({ value, size = 'md' }: { value?: number; size?: 'sm' | 'md' }) {
  const colors = useColors()
  const up = (value ?? 0) >= 0
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <View
      className={cn(
        'flex-row items-center gap-0.5 rounded-full',
        up ? 'bg-positive-soft' : 'bg-negative-soft',
        size === 'sm' ? 'px-2 py-0.5' : 'px-2.5 py-1',
      )}
    >
      <Icon size={size === 'sm' ? 12 : 14} color={up ? colors.positive : colors.negative} strokeWidth={2.5} />
      <Text
        className={cn(
          'font-money font-semibold tabular-nums',
          up ? 'text-positive' : 'text-negative',
          size === 'sm' ? 'text-xs' : 'text-sm',
        )}
      >
        {formatPct(Math.abs(value ?? 0), false)}
      </Text>
    </View>
  )
}
