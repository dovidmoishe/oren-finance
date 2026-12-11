import { View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { AGENT_STATUS_DOT, agentPalette, monogram } from '@/lib/agents'
import type { RunStatus } from '@/types/strategies'

/** Letter colours on the painted grounds: the brand's ink and mist, the same in both themes. */
const INK = '#13100c'
const MIST = '#fefbf5'

/**
 * An agent's face: the first letter of its name on a ground painted from the valley's colours,
 * picked from `seed` (its id) so every agent keeps its own. Its status shows as a dot.
 */
export function AgentAvatar({
  name,
  seed,
  size = 40,
  status,
}: {
  name: string
  seed: string
  size?: number
  status?: RunStatus
}) {
  const dot = Math.max(8, Math.round(size * 0.26))
  const palette = agentPalette(seed)
  return (
    <View style={{ width: size, height: size }}>
      <View
        // The ground is a runtime gradient, so it goes in `style`.
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.36,
          experimental_backgroundImage: `linear-gradient(145deg, ${palette.from}, ${palette.to})`,
        }}
        className="items-center justify-center"
      >
        <Text
          style={{ fontSize: Math.round(size * 0.44), color: palette.ink ? INK : MIST }}
          className="font-display font-bold"
        >
          {monogram(name)}
        </Text>
      </View>
      {status ? (
        <View
          style={{ width: dot, height: dot, borderRadius: dot / 2 }}
          className={cn('absolute -bottom-0.5 -right-0.5 border-2 border-background', AGENT_STATUS_DOT[status])}
        />
      ) : null}
    </View>
  )
}
