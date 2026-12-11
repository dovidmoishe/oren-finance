import { View } from 'react-native'
import { cn } from 'heroui-native/utils'
import Svg, { Path } from 'react-native-svg'
import { AGENT_STATUS_DOT, agentPalette, type AgentPalette } from '@/lib/agents'
import type { RunStatus } from '@/types/strategies'

// Pixel portraits share a 16-unit grid. Cutouts keep eyes and markings legible at chat size.
const portraits = {
  fox: 'M1 2h3v2h2v2h4V4h2V2h3v7h-2v2h-2v2H9v2H7v-2H5v-2H3V9H1z M4 7v2h2V7z M10 7v2h2V7z',
  bear: 'M1 3h4v2h6V3h4v4h-1v5h-2v2H4v-2H2V7H1z M4 7v2h2V7z M10 7v2h2V7z M7 10v2h2v-2z',
  rabbit: 'M3 0h3v3h1v3h2V3h1V0h3v6h-1v1h2v5h-2v2H4v-2H2V7h2V6H3z M5 8v2h2V8z M9 8v2h2V8z',
  frog: 'M2 3h4v2h4V3h4v4h1v5h-2v2H3v-2H1V7h1z M3 4v2h2V4z M11 4v2h2V4z M4 9v2h8V9h-1v1H5V9z',
  owl: 'M2 2h2v2h8V2h2v9h-2v2h-2v1H6v-1H4v-2H2z M3 6v3h4V6z M9 6v3h4V6z M7 10v2h2v-2z',
  cat: 'M2 1h2v2h2v2h4V3h2V1h2v12h-2v1H4v-1H2z M4 7v2h3V7z M9 7v2h3V7z M7 10v1h2v-1z',
} satisfies Record<AgentPalette['portrait'], string>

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
