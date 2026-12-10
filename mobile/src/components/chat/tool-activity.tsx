import { View } from 'react-native'
import { ShimmerText } from '@/components/ui/shimmer-text'
import type { AgentToolActivity } from '@/types'

/** The API names each step in plain words; an older API that sends none gets a generic line. */
const stepText = (a: AgentToolActivity) => a.label ?? 'Working on it'

/** A shimmering line under the typing bubble with the step Oren is on. Gone once the answer lands. */
export function ToolActivity({ activities, done }: { activities: AgentToolActivity[]; done?: boolean }) {
  if (!activities.length || done) return null
  const current = activities.find((a) => a.status === 'running') ?? activities[activities.length - 1]
  return (
    <View className="mt-1.5 px-1">
      <ShimmerText key={current.callId} text={stepText(current)} />
    </View>
  )
}
