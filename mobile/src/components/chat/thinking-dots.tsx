import { useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'

/** A label that softly pulses while Oren works, e.g. the current tool step. */
export function ThinkingLine({ label, className }: { label: string; className?: string }) {
  const reduced = useReducedMotion()
  const opacity = useSharedValue(1)
  useEffect(() => {
    if (reduced) return
    opacity.value = withRepeat(withSequence(withTiming(0.35, { duration: 700 }), withTiming(1, { duration: 700 })), -1)
  }, [opacity, reduced])
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
  return (
    <Animated.Text
      accessibilityLabel={`Oren: ${label}`}
      style={style}
      className={className ?? 'font-sans text-[12px] text-muted'}
    >
      {label}
    </Animated.Text>
  )
}

function Dot({ delay }: { delay: number }) {
  const reduced = useReducedMotion()
  const lift = useSharedValue(0)
  useEffect(() => {
    if (reduced) return
    lift.value = withDelay(
      delay,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 320 }),
          withTiming(0, { duration: 320 }),
          withTiming(0, { duration: 360 }),
        ),
        -1,
      ),
    )
  }, [delay, lift, reduced])
  const style = useAnimatedStyle(() => ({
    opacity: 0.35 + lift.value * 0.55,
    transform: [{ translateY: -lift.value * 2.5 }],
  }))
  return <Animated.View style={style} className="size-1.5 rounded-full bg-muted" />
}

/** Typing bubble shown until Oren's first words arrive. */
export function TypingBubble() {
  return (
    <View
      accessibilityLabel="Oren is typing"
      style={TYPING_SHAPE}
      className="h-[34px] flex-row items-center gap-1 self-start bg-default px-3"
    >
      <Dot delay={0} />
      <Dot delay={160} />
      <Dot delay={320} />
    </View>
  )
}

/** The tail corner, with every corner set on its own (see the tails in turn-view). */
const TYPING_SHAPE = StyleSheet.create({
  shape: { borderTopLeftRadius: 17, borderTopRightRadius: 17, borderBottomRightRadius: 17, borderBottomLeftRadius: 5 },
}).shape
