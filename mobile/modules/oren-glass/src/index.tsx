import { requireNativeModule, requireNativeView } from 'expo'
import { useCallback, useState, type ComponentRef, type ReactNode, type Ref } from 'react'
import { findNodeHandle, Platform, processColor, View, type ViewProps } from 'react-native'
import { GlassView as IOSGlassView, isLiquidGlassAvailable } from 'expo-glass-effect'
import { useResolveClassNames, useUniwind } from 'uniwind'

const isAndroid = Platform.OS === 'android'
// iOS 26+: Apple's own Liquid Glass (UIGlassEffect) through expo-glass-effect.
const iosLiquid = Platform.OS === 'ios' && isLiquidGlassAvailable()

type NativeGlassProps = ViewProps & {
  targetId?: number
  cornerRadius: number
  blurRadius: number
  refraction: number
  tintColor: number
  rimStrength: number
  edgeColor: number
}

const NativeGlassTarget = isAndroid ? requireNativeView<ViewProps>('OrenGlass', 'GlassTargetView') : View
const NativeGlass = isAndroid ? requireNativeView<NativeGlassProps>('OrenGlass', 'GlassView') : null

/** "liquid" (Android 13+ lens, or iOS 26 Liquid Glass), "blur" (Android 12) or "none". */
export const glassSupport: 'liquid' | 'blur' | 'none' = isAndroid
  ? (requireNativeModule<{ supportLevel: 'liquid' | 'blur' | 'none' }>('OrenGlass').supportLevel ?? 'none')
  : iosLiquid
    ? 'liquid'
    : 'none'

/**
 * Wrap the content that moves behind glass. Glass panes must be siblings of the target,
 * never inside it. Use with `useGlassTarget()` to get the id the panes need.
 */
type HostView = ComponentRef<typeof View>

export function GlassTarget({
  ref,
  className,
  style,
  ...props
}: ViewProps & { ref?: Ref<HostView>; className?: string; children?: ReactNode }) {
  // Native views from requireNativeView don't receive Uniwind's className mapping; resolve it here.
  const resolved = useResolveClassNames(className ?? '')
  return <NativeGlassTarget ref={ref} collapsable={false} style={[resolved, style]} {...props} />
}

/** Returns a callback ref (`attach`) for <GlassTarget> and the native id to pass to <Glass target>. */
export function useGlassTarget() {
  const [targetId, setTargetId] = useState<number | undefined>()
  const attach = useCallback((node: HostView | null) => {
    setTargetId(node ? (findNodeHandle(node) ?? undefined) : undefined)
  }, [])
  return { attach, targetId }
}

export type GlassProps = ViewProps & {
  className?: string
  target?: number
  /** Corner radius in dp. Match the pane's border radius. */
  radius?: number
  /** Backdrop blur in dp. */
  blur?: number
  /** How far the edge lens bends the backdrop, in dp. */
  refraction?: number
  /** Tint laid over the backdrop, e.g. rgba(255,255,255,0.55). */
  tint?: string
  /** Rim highlight, 0 to 1. */
  rim?: number
  /** Hairline around the pane so it reads on a same-colored background. */
  edge?: string
  /** Android elevation for a soft shadow under the pane. */
  elevation?: number
  children?: ReactNode
}

export function Glass({
  className,
  target,
  radius = 24,
  blur = 3,
  refraction = 14,
  tint = 'rgba(255,255,255,0.18)',
  rim = 0.5,
  edge = 'rgba(0,0,0,0.07)',
  elevation = 0,
  style,
  ...rest
}: GlassProps) {
  const resolved = useResolveClassNames(className ?? '')
  const { theme } = useUniwind()
  if (iosLiquid) {
    // The system samples whatever is behind it, so iOS needs no target. Follow the app theme,
    // not the system one, so the glass matches when the user forces light or dark.
    return (
      <IOSGlassView
        glassEffectStyle="regular"
        isInteractive
        colorScheme={theme === 'dark' ? 'dark' : 'light'}
        style={[{ borderRadius: radius }, resolved, style]}
        {...rest}
      />
    )
  }
  if (!NativeGlass) {
    // Older iOS and web: a translucent pane.
    return <View style={[{ borderRadius: radius, backgroundColor: tint }, resolved, style]} {...rest} />
  }
  return (
    <NativeGlass
      targetId={target}
      cornerRadius={radius}
      blurRadius={blur}
      refraction={refraction}
      tintColor={(processColor(tint) as number) ?? 0}
      rimStrength={rim}
      edgeColor={(processColor(edge) as number) ?? 0}
      collapsable={false}
      style={[{ borderRadius: radius, elevation }, resolved, style]}
      {...rest}
    />
  )
}
