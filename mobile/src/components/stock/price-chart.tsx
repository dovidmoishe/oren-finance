import { useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, View, type LayoutChangeEvent } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Svg, { Circle, ClipPath, Defs, G, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { useCSSVariable } from 'uniwind'
import { haptic } from '@/services/haptics'
import { RotateCcw } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { formatUsd } from '@/lib/format'
import type { ChartRange, MarketCandle } from '@/types'
import {
  areaPath,
  candleShapes,
  candleWidth,
  fullView,
  indexAt,
  linePath,
  panView,
  priceAt,
  priceScale,
  priceTicks,
  shiftScale,
  stretchScale,
  timeLabel,
  timeTickIndexes,
  viewLimit,
  visibleRange,
  xAt,
  yAt,
  zoomView,
  type ChartMode,
  type PriceScale,
  type Viewport,
} from './price-chart-geometry'

type Props = {
  candles: MarketCandle[]
  mode: ChartMode
  range: ChartRange
  height?: number
  /** The bar under the crosshair, or null when the finger lifts. */
  onScrub?: (index: number | null) => void
  /** True while a finger is panning, zooming or scrubbing, so the page can hold its scroll. */
  onInteract?: (active: boolean) => void
}

/** Room for price labels on the right and time labels below, as on the web chart. */
const AXIS_RIGHT = 58
const AXIS_BOTTOM = 26
const PAD_TOP = 8
const TAG_HEIGHT = 20
/** How strongly an axis drag scales, per point dragged. */
const AXIS_DRAG = 0.006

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
 * candles, on dashed price levels with a right-hand price axis.
 *
 * - Drag the chart to move through time; pinch to zoom. Once the price axis is adjusted,
 *   dragging also moves prices up and down.
 * - Drag the price axis up or down to stretch or squash prices; drag the time axis sideways
 *   to zoom time.
 * - Hold for a crosshair that snaps to the bar in time and reads the price at the finger.
 * - Double-tap, or tap Reset, to fit everything again.
 *
 * Remount it (with a `key`) when the series changes, so the view starts fitted.
 */
export function PriceChart({ candles, mode, range, height = 300, onScrub, onInteract }: Props) {
  const colors = useChartColors()
  const [width, setWidth] = useState(0)
  const [view, setView] = useState<Viewport>(() => fullView(candles.length))
  /** Set once the price axis is dragged; until then prices fit the visible bars. */
  const [manual, setManual] = useState<PriceScale | null>(null)
  const [cross, setCross] = useState<{ index: number; y: number } | null>(null)

  const length = candles.length
  const plotWidth = Math.max(0, width - AXIS_RIGHT)
  const plotHeight = height - AXIS_BOTTOM - PAD_TOP
  const [from, to] = visibleRange(view, length)

  const shapes = useMemo(() => {
    if (!plotWidth || length < 2) return null
    const plot = { width: plotWidth, height: plotHeight }
    const scale = manual ?? priceScale(candles.slice(from, to + 1), mode)
    return {
      scale,
      ticks: priceTicks(scale),
      line: linePath(candles, scale, plot, view, from, to),
      area: areaPath(candles, scale, plot, view, from, to),
      candles: mode === 'candles' ? candleShapes(candles, scale, plot, view, from, to) : [],
      body: candleWidth(view, plotWidth),
    }
  }, [candles, length, mode, manual, view, from, to, plotWidth, plotHeight])

  const adjusted = manual !== null || view.start !== 0 || view.count !== length
  const reset = () => {
    if (adjusted) haptic.select()
    setView(fullView(length))
    setManual(null)
  }

  /** Moves the crosshair; a tick marks each new bar, after the firmer pick-up on the first. */
  const scrub = (x: number, y: number, first = false) => {
    if (!shapes) return
    const index = indexAt(Math.min(x, plotWidth), view, plotWidth, length)
    if (first) haptic.grab()
    else if (index !== cross?.index) haptic.select()
    if (first || index !== cross?.index) onScrub?.(index)
    setCross({ index, y: Math.max(0, Math.min(plotHeight, y - PAD_TOP)) })
  }
  const [dragging, setDragging] = useState(false)
  const begin = () => {
    setDragging(true)
    onInteract?.(true)
  }
  const finish = () => {
    setDragging(false)
    onInteract?.(false)
  }

  // A firm bump when a drag runs into the closest zoom, the widest view, or either end.
  const limit = viewLimit(view, length)
  const lastLimit = useRef(limit)
  useEffect(() => {
    if (dragging && limit && limit !== lastLimit.current) haptic.edge()
    lastLimit.current = limit
  }, [dragging, limit])

  const crosshair = Gesture.Pan()
    .runOnJS(true)
    .activateAfterLongPress(250)
    .onStart((e) => {
      begin()
      scrub(e.x, e.y, true)
    })
    .onUpdate((e) => scrub(e.x, e.y))
    .onFinalize(() => {
      setCross(null)
      onScrub?.(null)
      finish()
    })
  // Sideways drags pan time. Vertical drags scroll the page, unless the price axis has been
  // adjusted, in which case they move prices too.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-8, 8])
    .activeOffsetY(manual ? [-8, 8] : [-1000, 1000])
    .failOffsetY(manual ? [-1000, 1000] : [-12, 12])
    .onStart(begin)
    .onChange((e) => {
      setView((v) => panView(v, e.changeX, plotWidth, length))
      if (manual) setManual((s) => s && shiftScale(s, e.changeY, plotHeight))
    })
    .onFinalize(finish)
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart(begin)
    .onChange((e) => setView((v) => zoomView(v, e.scaleChange, e.focalX, plotWidth, length)))
    .onFinalize(finish)
  const doubleTap = Gesture.Tap().runOnJS(true).numberOfTaps(2).onEnd(reset)
  const plotGestures = Gesture.Race(crosshair, Gesture.Simultaneous(pan, pinch), doubleTap)

  // Dragging down squashes prices (a wider range); dragging up stretches them.
  const priceAxis = Gesture.Pan()
    .runOnJS(true)
    .minDistance(2)
    .onBegin(begin)
    .onChange((e) => {
      if (!shapes) return
      const fitted = shapes.scale
      setManual((s) => stretchScale(s ?? fitted, Math.exp(e.changeY * AXIS_DRAG)))
    })
    .onFinalize(finish)
  const priceAxisReset = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .maxDistance(10)
    .onEnd(() => {
      if (manual) haptic.select()
      setManual(null)
    })
  // Dragging right spreads the bars (zoom in), keeping the newest bars pinned to the right.
  const timeAxis = Gesture.Pan()
    .runOnJS(true)
    .minDistance(2)
    .onBegin(begin)
    .onChange((e) => setView((v) => zoomView(v, Math.exp(e.changeX * AXIS_DRAG), plotWidth, plotWidth, length)))
    .onFinalize(finish)

  const active = cross && shapes ? candles[cross.index] : undefined
  const crossX = cross ? xAt(cross.index, view, plotWidth) : 0
  const crossPrice = cross && shapes ? priceAt(cross.y, shapes.scale, plotHeight) : undefined
  const tagTop = (y: number) => Math.max(0, Math.min(plotHeight - TAG_HEIGHT, y - TAG_HEIGHT / 2)) + PAD_TOP
  const timeLeft = (x: number) => Math.max(0, Math.min(plotWidth - 84, x - 42))

  return (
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
              <ClipPath id="plot">
                <Rect x={0} y={0} width={plotWidth} height={plotHeight} />
              </ClipPath>
            </Defs>
            <G y={PAD_TOP}>
              {shapes.ticks.map((tick) => (
                <Line
                  key={tick}
                  x1={0}
                  x2={plotWidth}
                  y1={yAt(tick, shapes.scale, plotHeight)}
                  y2={yAt(tick, shapes.scale, plotHeight)}
                  stroke={colors.grid}
                  strokeDasharray="2 4"
                />
              ))}
              <G clipPath="url(#plot)">
                {mode === 'line' ? (
                  <>
                    <Path d={shapes.area} fill="url(#price-fade)" />
                    <Path d={shapes.line} stroke={colors.line} strokeWidth={2} fill="none" strokeLinejoin="round" />
                  </>
                ) : (
                  shapes.candles.map((c, i) => {
                    const color = c.rising ? colors.up : colors.down
                    return (
                      <G key={from + i}>
                        <Line x1={c.x} x2={c.x} y1={c.wickTop} y2={c.wickBottom} stroke={color} strokeWidth={1} />
                        <Rect x={c.x - shapes.body / 2} y={c.top} width={shapes.body} height={c.height} fill={color} />
                      </G>
                    )
                  })
                )}
              </G>
              {cross ? (
                <>
                  <Line
                    x1={crossX}
                    x2={crossX}
                    y1={0}
                    y2={plotHeight}
                    stroke={colors.crosshair}
                    strokeDasharray="4 3"
                  />
                  <Line
                    x1={0}
                    x2={plotWidth}
                    y1={cross.y}
                    y2={cross.y}
                    stroke={colors.crosshairSoft}
                    strokeDasharray="4 3"
                  />
                  {mode === 'line' && active ? (
                    <Circle cx={crossX} cy={yAt(active.close, shapes.scale, plotHeight)} r={4.5} fill={colors.line} />
                  ) : null}
                </>
              ) : null}
            </G>
          </Svg>

          {shapes.ticks.map((tick) => (
            <Text
              key={tick}
              className="absolute font-money text-[10px] tabular-nums"
              style={{ right: 6, top: tagTop(yAt(tick, shapes.scale, plotHeight)) + 3, color: colors.text }}
            >
              {formatUsd(tick)}
            </Text>
          ))}
          {timeTickIndexes(view, length).map((index) => (
            <Text
              key={index}
              className="absolute w-[84px] text-center text-[10px]"
              style={{ left: timeLeft(xAt(index, view, plotWidth)), bottom: 6, color: colors.text }}
            >
              {timeLabel(candles[index].timestamp, range)}
            </Text>
          ))}

          {/* Touch areas: the plot, the price axis on the right and the time axis below. */}
          <GestureDetector gesture={plotGestures}>
            <View
              collapsable={false}
              className="absolute left-0"
              style={{ top: PAD_TOP, width: plotWidth, height: plotHeight }}
            />
          </GestureDetector>
          <GestureDetector gesture={Gesture.Race(priceAxis, priceAxisReset)}>
            <View
              collapsable={false}
              accessibilityLabel="Price axis. Drag up or down to scale prices"
              className="absolute right-0 top-0"
              style={{ width: AXIS_RIGHT, height: plotHeight + PAD_TOP }}
            />
          </GestureDetector>
          <GestureDetector gesture={timeAxis}>
            <View
              collapsable={false}
              accessibilityLabel="Time axis. Drag sideways to zoom"
              className="absolute bottom-0 left-0"
              style={{ width: plotWidth, height: AXIS_BOTTOM }}
            />
          </GestureDetector>

          {cross && crossPrice !== undefined ? (
            <>
              <View
                pointerEvents="none"
                className="absolute justify-center rounded-md px-1.5"
                style={{ right: 2, top: tagTop(cross.y), height: TAG_HEIGHT, backgroundColor: colors.tag }}
              >
                <Text className="font-money text-[10px] font-semibold tabular-nums text-foreground">
                  {formatUsd(crossPrice)}
                </Text>
              </View>
              {active ? (
                <View
                  pointerEvents="none"
                  className="absolute w-[84px] items-center rounded-md py-0.5"
                  style={{ left: timeLeft(crossX), bottom: 3, backgroundColor: colors.tag }}
                >
                  <Text className="text-[10px] font-semibold text-foreground">
                    {timeLabel(active.timestamp, range)}
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}

          {adjusted && !cross ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset chart view"
              onPress={reset}
              hitSlop={8}
              className="absolute left-3 h-7 flex-row items-center gap-1 rounded-full px-2.5 active:opacity-70"
              style={{ top: PAD_TOP + 4, backgroundColor: colors.tag }}
            >
              <RotateCcw size={12} color={colors.text} />
              <Text className="text-[11px] font-medium" style={{ color: colors.text }}>
                Reset
              </Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </View>
  )
}
