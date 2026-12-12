import { useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  interpolate,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { Circle, ClipPath, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { Check } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { dayLabel, rangeLabel } from '@/lib/test-window'
import { sketchLine, testSteps, weekdaysBetween, type ProgressStep } from '@/lib/test-progress'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const AnimatedLine = Animated.createAnimatedComponent(Line)
const AnimatedRect = Animated.createAnimatedComponent(Rect)

const HEIGHT = 168
const TICKER_WIDTH = 92
const SAMPLES = 56
/** One sweep of the line across the window. */
const SWEEP_MS = 3_200
/** Past a full sweep, progress runs on to here while the drawing fades out before the next one. */
const FADED = 1.1

/** How visible the drawing is: it fades in as a sweep starts and out after it ends. */
const visibility = (p: number) => {
  'worklet'
  return interpolate(p, [0, 0.02, 1, FADED], [0, 1, 1, 0], Extrapolation.CLAMP)
}

/**
 * The wait while a try runs: the window being tried, a line that draws itself across it with
 * a day marker, and the steps the server works through. The line is an illustration, not
 * prices, and says so to screen readers. Calm and still when reduced motion is on.
 */
export function TestProgress({
  windowStart,
  windowEnd,
  finished,
}: {
  windowStart: string | null
  windowEnd: string | null
  /** The result has arrived: every step reads done and the line completes. */
  finished: boolean
}) {
  const elapsed = useElapsed(finished)
  const steps = testSteps(elapsed, finished)
  const comparing = finished || steps[2].state !== 'waiting'
  const range = rangeLabel(windowStart, windowEnd)

  return (
    <View className="flex-1 bg-background px-6 pt-8">
      <Animated.View entering={FadeIn.duration(320)} className="gap-1">
        <Text className="text-[15px] text-muted">Trying the rules on</Text>
        <Text className="font-display text-[30px] font-bold leading-[34px] tracking-tight text-foreground">
          {range ?? 'recent market days'}
        </Text>
      </Animated.View>

      <View className="flex-1 justify-center gap-12 pb-12">
        <Animated.View entering={FadeIn.delay(120).duration(420)}>
          <Sketch days={weekdaysBetween(windowStart, windowEnd)} comparing={comparing} finished={finished} />
        </Animated.View>
        <Animated.View entering={FadeIn.delay(220).duration(420)}>
          <Steps steps={steps} />
        </Animated.View>
      </View>

      <Text className="pb-10 text-center text-[13px] leading-[18px] text-muted">
        Paper money on past prices. This usually takes a few seconds.
      </Text>
    </View>
  )
}

/** Milliseconds since the screen opened, ticking a few times a second until the result arrives. */
function useElapsed(finished: boolean) {
  const [startedAt] = useState(() => Date.now())
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (finished) return
    const id = setInterval(() => setElapsed(Date.now() - startedAt), 250)
    return () => clearInterval(id)
  }, [finished, startedAt])
  return elapsed
}

/** The illustrative line, its day marker and, once comparing, the buy-and-hold line. */
function Sketch({ days, comparing, finished }: { days: string[]; comparing: boolean; finished: boolean }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const [width, setWidth] = useState(0)
  const progress = useSharedValue(reduced ? 1 : 0)
  const holdOpacity = useSharedValue(0)
  const still = reduced || finished

  const shape = useMemo(() => drawing(width, sketchLine(SAMPLES)), [width])
  const hold = useMemo(() => drawing(width, sketchLine(SAMPLES, 0.18)), [width])

  useEffect(() => {
    if (still) {
      progress.set(withTiming(1, { duration: reduced ? 0 : 420, easing: Easing.out(Easing.cubic) }))
      return
    }
    progress.set(0)
    progress.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.cubic) }),
          withTiming(1, { duration: 400 }),
          withTiming(FADED, { duration: 450, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 0 }),
        ),
        -1,
      ),
    )
  }, [progress, still, reduced])

  useEffect(() => {
    holdOpacity.set(withTiming(comparing ? 1 : 0, { duration: reduced ? 0 : 600 }))
  }, [comparing, holdOpacity, reduced])

  const lineProps = useAnimatedProps(() => {
    // Drawn up to the marker's x, so the head of the line and the dot move together.
    const x = interpolate(progress.get(), [0, 1], [shape.xs[0], shape.xs[shape.xs.length - 1]], Extrapolation.CLAMP)
    return {
      strokeDashoffset: shape.total - interpolate(x, shape.xs, shape.lengths),
      opacity: visibility(progress.get()),
    }
  })
  const holdProps = useAnimatedProps(() => ({ opacity: holdOpacity.get() * 0.9 }))
  const washFade = useAnimatedProps(() => ({ opacity: visibility(progress.get()) }))
  const washProps = useAnimatedProps(() => ({
    width: interpolate(progress.get(), [0, 1], [shape.xs[0], shape.xs[shape.xs.length - 1]], Extrapolation.CLAMP),
  }))

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="An illustration of the rules being replayed day by day. Not real prices."
    >
      {days.length && !reduced ? <DayTicker days={days} progress={progress} width={width} finished={finished} /> : null}
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {width ? (
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient id="sketch-fade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset={0} stopColor={colors.brand} stopOpacity={0.35} />
                <Stop offset={0.25} stopColor={colors.brand} stopOpacity={1} />
              </LinearGradient>
              <LinearGradient id="sketch-wash" x1="0" y1="0" x2="0" y2="1">
                <Stop offset={0} stopColor={colors.brand} stopOpacity={0.14} />
                <Stop offset={1} stopColor={colors.brand} stopOpacity={0} />
              </LinearGradient>
              <ClipPath id="sketch-drawn">
                <AnimatedRect animatedProps={washProps} x={0} y={0} height={HEIGHT} />
              </ClipPath>
            </Defs>
            <AnimatedPath
              animatedProps={washFade}
              d={shape.area}
              fill="url(#sketch-wash)"
              clipPath="url(#sketch-drawn)"
            />
            <Line x1={0} x2={width} y1={HEIGHT - 1} y2={HEIGHT - 1} stroke={colors.border} strokeWidth={1} />
            <AnimatedPath
              animatedProps={holdProps}
              d={hold.d}
              stroke={colors.muted}
              strokeWidth={1.5}
              strokeDasharray="3 5"
              strokeLinecap="round"
              fill="none"
            />
            <AnimatedPath
              animatedProps={lineProps}
              d={shape.d}
              stroke="url(#sketch-fade)"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={[shape.total, shape.total]}
              fill="none"
            />
            {reduced ? null : <Marker shape={shape} progress={progress} />}
          </Svg>
        ) : null}
      </View>
    </View>
  )
}

/** The head of the line: a dot with a soft halo and a faint guide down to the baseline. */
function Marker({ shape, progress }: { shape: Drawing; progress: SharedValue<number> }) {
  const colors = useColors()
  const guide = useAnimatedProps(() => {
    const x = interpolate(progress.get(), [0, 1], [shape.xs[0], shape.xs[shape.xs.length - 1]], Extrapolation.CLAMP)
    return {
      x1: x,
      x2: x,
      y1: interpolate(x, shape.xs, shape.ys),
      y2: HEIGHT - 1,
      strokeOpacity: 0.25 * visibility(progress.get()),
    }
  })
  const dot = useAnimatedProps(() => {
    const x = interpolate(progress.get(), [0, 1], [shape.xs[0], shape.xs[shape.xs.length - 1]], Extrapolation.CLAMP)
    return { cx: x, cy: interpolate(x, shape.xs, shape.ys), opacity: visibility(progress.get()) }
  })
  return (
    <>
      <AnimatedLine animatedProps={guide} stroke={colors.brand} strokeWidth={1} />
      <AnimatedCircle animatedProps={dot} r={10} fill={colors.brand} fillOpacity={0.16} />
      <AnimatedCircle animatedProps={dot} r={4.5} fill={colors.brand} stroke={colors.background} strokeWidth={2} />
    </>
  )
}

/** The day under the marker, sliding along with it. Illustrative: it sweeps the window's weekdays. */
function DayTicker({
  days,
  progress,
  width,
  finished,
}: {
  days: string[]
  progress: SharedValue<number>
  width: number
  finished: boolean
}) {
  const [index, setIndex] = useState(0)
  const last = days.length - 1
  useAnimatedReaction(
    () => Math.round(Math.min(progress.get(), 1) * last),
    (next, previous) => {
      if (next !== previous) scheduleOnRN(setIndex, next)
    },
  )
  const style = useAnimatedStyle(() => {
    const x = Math.min(progress.get(), 1) * width - TICKER_WIDTH / 2
    return {
      opacity: finished ? 1 : visibility(progress.get()),
      transform: [{ translateX: Math.min(Math.max(x, 0), Math.max(width - TICKER_WIDTH, 0)) }],
    }
  })
  const day = finished ? days[last] : days[Math.min(index, last)]
  return (
    <Animated.View style={[{ width: TICKER_WIDTH }, style]} className="mb-2 items-center">
      <Text className="font-money text-[13px] font-medium tabular-nums text-brand-text">
        {day ? dayLabel(day).replace(/, \d{4}$/, '') : ''}
      </Text>
    </Animated.View>
  )
}

/** The steps a try works through; the active one breathes, done ones get a check. */
function Steps({ steps }: { steps: ProgressStep[] }) {
  return (
    <View className="gap-4">
      {steps.map((step) => (
        <View key={step.label} className="flex-row items-center gap-3.5">
          <StepMark state={step.state} />
          <Text
            className={cn(
              'flex-1 text-[16px]',
              step.state === 'active' && 'font-semibold text-foreground',
              step.state === 'done' && 'text-foreground',
              step.state === 'waiting' && 'text-muted-2',
            )}
          >
            {step.label}
          </Text>
        </View>
      ))}
    </View>
  )
}

function StepMark({ state }: { state: ProgressStep['state'] }) {
  const colors = useColors()
  const reduced = useReducedMotion()
  const pulse = useSharedValue(0)
  useEffect(() => {
    if (state !== 'active' || reduced) return
    pulse.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true))
  }, [pulse, reduced, state])
  const ring = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.get() * 0.35 }],
    opacity: 0.5 - pulse.get() * 0.4,
  }))

  if (state === 'done')
    return (
      <Animated.View
        entering={FadeIn.duration(220)}
        className="size-[22px] items-center justify-center rounded-full bg-brand"
      >
        <Check size={13} strokeWidth={3} color={colors.background} />
      </Animated.View>
    )
  if (state === 'active')
    return (
      <View className="size-[22px] items-center justify-center">
        <Animated.View style={ring} className="absolute size-[22px] rounded-full bg-brand" />
        <View className="size-2.5 rounded-full bg-brand" />
      </View>
    )
  return <View className="size-[22px] rounded-full border-[1.5px] border-border-strong" />
}

interface Drawing {
  d: string
  total: number
  xs: number[]
  ys: number[]
  /** Length of the line up to each point. */
  lengths: number[]
  /** The line closed down to the baseline, for the wash under it. */
  area: string
}

/** A sketch line laid out in pixels, with its length for the draw-on effect. */
function drawing(width: number, points: { x: number; y: number }[]): Drawing {
  const pad = 12
  const xs = points.map((p) => pad + p.x * Math.max(width - pad * 2, 0))
  const ys = points.map((p) => pad + p.y * (HEIGHT - pad * 2))
  const lengths = [0]
  for (let i = 1; i < xs.length; i++) lengths.push(lengths[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
  const d = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')
  const area = `${d} L${xs[xs.length - 1].toFixed(1)},${HEIGHT} L${xs[0].toFixed(1)},${HEIGHT} Z`
  return { d, total: Math.max(lengths[lengths.length - 1], 1), xs, ys, lengths, area }
}
