import { useMemo, useState } from 'react'
import { View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { useCSSVariable } from 'uniwind'
import * as Haptics from 'expo-haptics'
import { Text } from '@/components/ui/text'
import { formatUsd } from '@/lib/format'
import type { ChartRange, MarketCandle } from '@/types'
import {
  areaPath,
  candleShapes,
  candleWidth,
  indexAt,
  linePath,
  priceAt,
  priceScale,
  priceTicks,
  timeLabel,
  timeTickIndexes,
  xAt,
  yAt,
  type ChartMode,
} from './price-chart-geometry'

type Props = {
  candles: MarketCandle[]
  mode: ChartMode
  range: ChartRange
  height?: number
  /** The bar under the finger while scrubbing, or null when the finger lifts. */
  onScrub?: (index: number | null) => void
}

/** Room for price labels on the right and time labels below, as on the web chart. */
const AXIS_RIGHT = 58
const AXIS_BOTTOM = 22
const PAD_TOP = 8
const TAG_HEIGHT = 20

function useChartColors() {
  const [text, grid, crosshair, crosshairSoft, line, area, up, down, tag] = useCSSVariable([
    '--color-chart-text',
    '--color-chart-grid',
    '--color-chart-crosshair',
    '--color-chart-crosshair-soft',
    '--color-chart-line',
    '--color-chart-area',
    '--color-chart-up',
    '--color-chart-down',
    '--color-panel-subtle',
  ]) as string[]
  return { text, grid, crosshair, crosshairSoft, line, area, up, down, tag }
}

/**
 * The stock price chart in the web chart's style: an ink line over a soft fade, or solid
 * candles, on dashed price levels with a right-hand price axis. Drag sideways, or hold and
 * drag anywhere, for a crosshair that snaps to the bar in time and reads the price at the
 * finger's height.
 */
export function PriceChart({ candles, mode, range, height = 300, onScrub }: Props) {
  const colors = useChartColors()
  const [width, setWidth] = useState(0)
  const [cross, setCross] = useState<{ index: number; y: number } | null>(null)

  const plotWidth = Math.max(0, width - AXIS_RIGHT)
  const plotHeight = height - AXIS_BOTTOM - PAD_TOP
  const plot = { width: plotWidth, height: plotHeight }
  const shapes = useMemo(() => {
    if (!plotWidth || candles.length < 2) return null
    const plot = { width: plotWidth, height: plotHeight }
    const scale = priceScale(candles, mode)
    return {
      scale,
      ticks: priceTicks(scale),
      line: linePath(candles, scale, plot),
      area: areaPath(candles, scale, plot),
      candles: mode === 'candles' ? candleShapes(candles, scale, plot) : [],
      body: candleWidth(candles.length, plot.width),
    }
  }, [candles, mode, plotWidth, plotHeight])

  const move = (x: number, y: number) => {
    if (!shapes) return
    const index = indexAt(x, candles.length, plot.width)
    const clampedY = Math.max(0, Math.min(plot.height, y - PAD_TOP))
    if (index !== cross?.index) {
      onScrub?.(index)
      void Haptics.selectionAsync()
    }
    setCross({ index, y: clampedY })
  }
  const end = () => {
    setCross(null)
    onScrub?.(null)
  }

  // A sideways drag scrubs at once; a hold starts it in any direction. Once scrubbing, the
  // finger moves freely in both axes. A quick vertical swipe still scrolls the page.
  const sideways = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onStart((e) => move(e.x, e.y))
    .onUpdate((e) => move(e.x, e.y))
    .onFinalize(end)
  const held = Gesture.Pan()
    .runOnJS(true)
    .activateAfterLongPress(220)
    .onStart((e) => move(e.x, e.y))
    .onUpdate((e) => move(e.x, e.y))
    .onFinalize(end)

  const active = cross && shapes ? candles[cross.index] : undefined
  const crossX = cross ? xAt(cross.index, candles.length, plot.width) : 0
  const crossPrice = cross && shapes ? priceAt(cross.y, shapes.scale, plot.height) : undefined
  const tagTop = (y: number) => Math.max(0, Math.min(plot.height - TAG_HEIGHT, y - TAG_HEIGHT / 2)) + PAD_TOP
  const timeLeft = (x: number) => Math.max(0, Math.min(plot.width - 84, x - 42))

  return (
    <GestureDetector gesture={Gesture.Race(sideways, held)}>
      <View
        onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
        style={{ height }}
        accessibilityRole="image"
        accessibilityLabel={mode === 'candles' ? 'Candlestick price chart' : 'Price chart'}
      >
        {shapes ? (
          <>
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id="price-fade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={colors.area} stopOpacity={0.14} />
                  <Stop offset="1" stopColor={colors.area} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <G y={PAD_TOP}>
                {shapes.ticks.map((tick) => (
                  <Line
                    key={tick}
                    x1={0}
                    x2={plot.width}
                    y1={yAt(tick, shapes.scale, plot.height)}
                    y2={yAt(tick, shapes.scale, plot.height)}
                    stroke={colors.grid}
                    strokeDasharray="2 4"
                  />
                ))}
                {mode === 'line' ? (
                  <>
                    <Path d={shapes.area} fill="url(#price-fade)" />
                    <Path d={shapes.line} stroke={colors.line} strokeWidth={2} fill="none" strokeLinejoin="round" />
                  </>
                ) : (
                  shapes.candles.map((c, i) => {
                    const color = c.rising ? colors.up : colors.down
                    return (
                      <G key={i}>
                        <Line x1={c.x} x2={c.x} y1={c.wickTop} y2={c.wickBottom} stroke={color} strokeWidth={1} />
                        <Rect x={c.x - shapes.body / 2} y={c.top} width={shapes.body} height={c.height} fill={color} />
                      </G>
                    )
                  })
                )}
                {cross ? (
                  <>
                    <Line
                      x1={crossX}
                      x2={crossX}
                      y1={0}
                      y2={plot.height}
                      stroke={colors.crosshair}
                      strokeDasharray="4 3"
                    />
                    <Line
                      x1={0}
                      x2={plot.width}
                      y1={cross.y}
                      y2={cross.y}
                      stroke={colors.crosshairSoft}
                      strokeDasharray="4 3"
                    />
                    {mode === 'line' && active ? (
                      <Circle
                        cx={crossX}
                        cy={yAt(active.close, shapes.scale, plot.height)}
                        r={4.5}
                        fill={colors.line}
                      />
                    ) : null}
                  </>
                ) : null}
              </G>
            </Svg>

            {shapes.ticks.map((tick) => (
              <Text
                key={tick}
                className="absolute font-money text-[10px] tabular-nums"
                style={{ right: 6, top: tagTop(yAt(tick, shapes.scale, plot.height)) + 3, color: colors.text }}
              >
                {formatUsd(tick)}
              </Text>
            ))}
            {timeTickIndexes(candles.length).map((index) => (
              <Text
                key={index}
                className="absolute w-[84px] text-center text-[10px]"
                style={{ left: timeLeft(xAt(index, candles.length, plot.width)), bottom: 4, color: colors.text }}
              >
                {timeLabel(candles[index].timestamp, range)}
              </Text>
            ))}

            {cross && crossPrice !== undefined ? (
              <>
                <View
                  className="absolute justify-center rounded-md px-1.5"
                  style={{ right: 2, top: tagTop(cross.y), height: TAG_HEIGHT, backgroundColor: colors.tag }}
                >
                  <Text className="font-money text-[10px] font-semibold tabular-nums text-foreground">
                    {formatUsd(crossPrice)}
                  </Text>
                </View>
                {active ? (
                  <View
                    className="absolute w-[84px] items-center rounded-md py-0.5"
                    style={{ left: timeLeft(crossX), bottom: 1, backgroundColor: colors.tag }}
                  >
                    <Text className="text-[10px] font-semibold text-foreground">
                      {timeLabel(active.timestamp, range)}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : null}
          </>
        ) : null}
      </View>
    </GestureDetector>
  )
}
