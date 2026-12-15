import { createContext, useContext, useId, type ReactNode } from 'react'
import { Image, StyleSheet, View, useWindowDimensions, type ImageSourcePropType } from 'react-native'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { Glass, GlassTarget, useGlassTarget, type GlassProps } from 'oren-glass'
import { useGlassTint } from '@/components/ui/glass-theme'
import { useColors } from '@/components/ui/use-colors'

/** Oren's painted world. Each onboarding step gets its own place in the valley. */
export const SCENES = {
  valley: require('@/assets/images/valley.webp'),
  lake: require('@/assets/images/lake.webp'),
  garden: require('@/assets/images/garden.webp'),
} satisfies Record<string, ImageSourcePropType>

const SceneGlassContext = createContext<number | undefined>(undefined)

/**
 * A painting band at the top of the screen that fades into the page, so text below
 * sits on calm ground (brand rule: text never sits on busy painting). Children float
 * over the painting; use <SceneGlass> for controls so they refract the scene.
 */
export function Scene({
  source,
  height,
  focus = 'center',
  children,
}: {
  source: ImageSourcePropType
  height: number
  /** Which part of a wide painting to keep on a tall phone. */
  focus?: 'left' | 'center' | 'right'
  children?: ReactNode
}) {
  const { attach, targetId } = useGlassTarget()
  const id = useId().replace(/:/g, '')
  const { background } = useColors()
  const { width } = useWindowDimensions()
  // Cover the band, keep the sky at the top, and slide wide paintings to the chosen side.
  const asset = Image.resolveAssetSource(source)
  const aspect = asset?.width && asset?.height ? asset.width / asset.height : 1.5
  const imageWidth = Math.max(width, height * aspect)
  const left = focus === 'left' ? 0 : focus === 'right' ? width - imageWidth : (width - imageWidth) / 2
  return (
    <View style={{ height }} className="w-full overflow-hidden">
      <GlassTarget ref={attach} className="absolute inset-0">
        <Image
          source={source}
          resizeMode="cover"
          className="absolute top-0"
          style={{ left, width: imageWidth, height: imageWidth / aspect }}
        />
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={background} stopOpacity={0} />
              <Stop offset="0.55" stopColor={background} stopOpacity={0} />
              <Stop offset="0.88" stopColor={background} stopOpacity={0.85} />
              <Stop offset="1" stopColor={background} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
        </Svg>
      </GlassTarget>
      <SceneGlassContext.Provider value={targetId}>
        <View pointerEvents="box-none" className="absolute inset-0">
          {children}
        </View>
      </SceneGlassContext.Provider>
    </View>
  )
}

/** Liquid glass over the scene: Apple's on iOS 26, Oren's lens module on Android. */
export function SceneGlass(props: Omit<GlassProps, 'target'>) {
  const target = useContext(SceneGlassContext)
  const glass = useGlassTint()
  return (
    <Glass target={target} tint={glass.tint} edge={glass.edge} rim={glass.rim} elevation={glass.elevation} {...props} />
  )
}
