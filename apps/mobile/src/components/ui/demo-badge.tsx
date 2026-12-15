import { View } from 'react-native'
import { Text } from '@/components/ui/text'
import { cn } from 'heroui-native/utils'
import { DEMO_MODE } from '@/services/config'

/** Shown wherever fixture data could be mistaken for live data. */
export function DemoBadge({ className }: { className?: string }) {
  if (!DEMO_MODE) return null
  return (
    <View className={cn('self-start rounded-full bg-brand-soft px-2.5 py-1', className)}>
      <Text className="text-xs font-medium text-brand-text">Demo data</Text>
    </View>
  )
}
