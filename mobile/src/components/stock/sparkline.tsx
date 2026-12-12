import { useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { useColors } from '@/components/ui/use-colors'

/** Line chart of closing prices; fills the width it is given. */
export function Sparkline({
  values,
  height = 48,
  strokeWidth = 2,
}: {
  values: number[]
  height?: number
  strokeWidth?: number
}) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)

  const rising = values.length > 1 && values[values.length - 1] >= values[0]
  const path = width && values.length > 1 ? linePath(values, width, height, strokeWidth) : ''

  return (
    <View onLayout={onLayout} style={{ height }}>
      {path ? (
        <Svg width={width} height={height}>
          <Path d={path} stroke={rising ? colors.positive : colors.negative} strokeWidth={strokeWidth} fill="none" />
        </Svg>
      ) : null}
    </View>
  )
}

function linePath(values: number[], width: number, height: number, pad: number) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width
      const y = pad + (1 - (value - min) / span) * (height - pad * 2)
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}
