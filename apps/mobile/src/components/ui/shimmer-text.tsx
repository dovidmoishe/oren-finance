import { useEffect } from 'react'
import Animated, {
  Easing,
  FadeIn,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { shimmerGlow, shimmerHead } from '@/lib/shimmer'
import { useColors } from './use-colors'

/** Letters either side of the band's centre that catch the light. */
const RADIUS = 5
/** The size of a reply's body, so "Thinking" reads as the start of the answer. */
const TEXT_CLASS = 'font-sans text-[16px] leading-[22px]'

/**
 * Text with a soft band of light sweeping across it, for "Oren is on this step" lines.
 * Each letter brightens from muted to foreground as the band passes. Static when reduced motion is on.
 */
export function ShimmerText({ text }: { text: string }) {
  const reduced = useReducedMotion()
  const { muted, foreground } = useColors()
  const progress = useSharedValue(0)
  const letters = Array.from(text)

  useEffect(() => {
    if (reduced) return
    progress.set(0)
    progress.set(
      withRepeat(withTiming(1, { duration: 900 + letters.length * 35, easing: Easing.inOut(Easing.quad) }), -1),
    )
  }, [progress, reduced, letters.length])

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      // One spoken label for the whole line, not one stop per letter.
      accessible
      accessibilityRole="text"
      accessibilityLabel={text}
      className="flex-row"
    >
      {reduced ? (
        <Animated.Text className={`${TEXT_CLASS} text-muted`}>{text}</Animated.Text>
      ) : (
        letters.map((letter, i) => (
          <Letter
            // Letters repeat, so the index is the only stable key; the text never reorders.
            key={i}
            letter={letter}
            index={i}
            length={letters.length}
            progress={progress}
            dim={muted}
            lit={foreground}
          />
        ))
      )}
    </Animated.View>
  )
}

function Letter({
  letter,
  index,
  length,
  progress,
  dim,
  lit,
}: {
  letter: string
  index: number
  length: number
  progress: SharedValue<number>
  dim: string
  lit: string
}) {
  const style = useAnimatedStyle(() => ({
    color: interpolateColor(
      shimmerGlow(index, shimmerHead(progress.get(), length, RADIUS), RADIUS),
      [0, 1],
      [dim, lit],
    ),
  }))
  return (
    <Animated.Text style={style} className={TEXT_CLASS}>
      {letter}
    </Animated.Text>
  )
}
