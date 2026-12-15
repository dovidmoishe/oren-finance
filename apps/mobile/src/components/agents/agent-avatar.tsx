import { View } from 'react-native'
import { cn } from 'heroui-native/utils'
import Svg, { Path } from 'react-native-svg'
import { AGENT_STATUS_DOT } from '@/lib/agents'
import { agentPalette, portraits } from '../../../../web/components/agent/agent-portraits'
import type { RunStatus } from '@/types/strategies'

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
        <Svg width={size * 0.77} height={size * 0.77} viewBox="0 0 16 16" accessibilityLabel={name}>
          <Path d={portraits[palette.portrait]} fill={palette.ink ? '#49352f' : '#fff3dc'} fillRule="evenodd" />
        </Svg>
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
