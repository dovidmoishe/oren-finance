import { useMemo, useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg'
import * as Haptics from 'expo-haptics'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { formatUsd } from '@/lib/format'

type Props = {
  values: number[]
  height?: number
  /** Draws high/low labels and allows finger scrubbing. */
  interactive?: boolean
  onScrub?: (index: number | null) => void
  /** The headline move in percent. When set, it picks the line color so the line and the change pill agree. */
  change?: number
}

const PAD_Y = 28

/** Price line with a soft fill. Interactive mode adds high/low labels and drag-to-scrub. */
export function AreaChart({ values, height = 240, interactive = false, onScrub, change }: Props) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const [active, setActive] = useState<number | null>(null)

  const rising = change !== undefined ? change >= 0 : values.length > 1 && values[values.length - 1] >= values[0]
  const stroke = rising ? colors.positive : colors.negative
  const padY = interactive ? PAD_Y : 4

  const geometry = useMemo(() => {
    if (!width || values.length < 2) return null
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = max - min || 1
    const points = values.map((v, i) => ({
      x: (i / (values.length - 1)) * width,
      y: padY + (1 - (v - min) / span) * (height - padY * 2),
    }))
    const line = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')
    const area = `${line} L${width},${height} L0,${height} Z`
    return { points, line, area, maxIndex: values.indexOf(max), minIndex: values.indexOf(min), min, max }
  }, [values, width, height, padY])

  const scrubTo = (x: number) => {
    if (!width || values.length < 2) return
    const index = Math.max(0, Math.min(values.length - 1, Math.round((x / width) * (values.length - 1))))
    if (index === active) return
    setActive(index)
    onScrub?.(index)
    void Haptics.selectionAsync()
  }
  const endScrub = () => {
    setActive(null)
    onScrub?.(null)
  }
  // Horizontal drags scrub; vertical drags fail the gesture so the page still scrolls.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(interactive)
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onStart((e) => scrubTo(e.x))
    .onUpdate((e) => scrubTo(e.x))
    .onFinalize(endScrub)

  const point = active !== null ? geometry?.points[active] : undefined
  const label = (x: number) => Math.max(0, Math.min(width - 72, x - 36))

  return (
    <GestureDetector gesture={pan}>
      <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
        {geometry ? (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={stroke} stopOpacity={0.16} />
                <Stop offset="1" stopColor={stroke} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Path d={geometry.area} fill="url(#fill)" />
            <Path
              d={geometry.line}
              stroke={stroke}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {point ? (
              <>
                <Line
                  x1={point.x}
                  x2={point.x}
                  y1={0}
                  y2={height}
                  stroke={colors.muted}
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <Circle cx={point.x} cy={point.y} r={5} fill={colors.background} stroke={stroke} strokeWidth={2.5} />
              </>
            ) : interactive ? (
              <Circle
                cx={geometry.points[values.length - 1].x - 3}
                cy={geometry.points[values.length - 1].y}
                r={4}
                fill={stroke}
              />
            ) : null}
          </Svg>
        ) : null}
        {geometry && interactive && active === null ? (
          <>
            <Text
              className="absolute top-1 w-[72px] text-center font-money text-xs tabular-nums text-muted"
              style={{ left: label(geometry.points[geometry.maxIndex].x) }}
            >
              {formatUsd(geometry.max)}
            </Text>
            <Text
              className="absolute bottom-1 w-[72px] text-center font-money text-xs tabular-nums text-muted"
              style={{ left: label(geometry.points[geometry.minIndex].x) }}
            >
              {formatUsd(geometry.min)}
            </Text>
          </>
        ) : null}
      </View>
    </GestureDetector>
  )
}
