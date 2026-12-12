import { useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import Svg, { Rect } from 'react-native-svg'
import { useColors } from '@/components/ui/use-colors'
import { barRects, sample } from './bar-geometry'

/**
 * Closing prices as thin vertical bars rising from the floor. The color is the day's
 * direction (green up, red down); without data it draws nothing rather than a flat line.
 */
export function BarSpark({
  values,
  height = 36,
  change,
  bars = 28,
}: {
  values: number[]
  height?: number
  change?: number
  bars?: number
}) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)
  const points = sample(values, bars)
  const rising = change !== undefined ? change >= 0 : points.length > 1 && points[points.length - 1] >= points[0]
  const color = rising ? colors.positive : colors.negative

  return (
    <View onLayout={onLayout} style={{ height }}>
      {width && points.length > 1 ? (
        <Svg width={width} height={height}>
          {barRects(points, width, height, bars).map((bar, index) => (
            <Rect
              key={index}
              x={bar.x}
              y={bar.y}
              width={bar.width}
              height={bar.height}
              rx={bar.width / 2}
              fill={color}
              opacity={0.35 + 0.65 * (index / (points.length - 1))}
            />
          ))}
        </Svg>
      ) : null}
    </View>
  )
}
