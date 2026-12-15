import { useId } from 'react'
import { View } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

/** Soft mist at the screen edges so text dissolves under the glass instead of cutting off. */
export function Fade({ edge, height, color }: { edge: 'top' | 'bottom'; height: number; color: string }) {
  // Ids are document-wide in SVG; useId keeps two fades on screen from sharing one.
  const id = `fade-${edge}-${useId().replace(/:/g, '')}`
  const solid = edge === 'top' ? 0 : 1
  return (
    <View
      pointerEvents="none"
      className={edge === 'top' ? 'absolute inset-x-0 top-0' : 'absolute inset-x-0 bottom-0'}
      style={{ height }}
    >
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor={color} stopOpacity={solid ? 0 : 1} />
            <Stop offset={solid ? 0.3 : 0.75} stopColor={color} stopOpacity={solid ? 0.85 : 0.97} />
            <Stop offset={1} stopColor={color} stopOpacity={solid ? 1 : 0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}
