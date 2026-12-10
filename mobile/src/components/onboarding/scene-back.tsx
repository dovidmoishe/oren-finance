import { Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowLeft, X } from 'lucide-react-native'
import { SceneGlass } from '@/components/onboarding/scene'
import { useGlassTint } from '@/components/ui/glass-theme'
import { haptic } from '@/services/haptics'

/** Round glass button at the top of a scene: back by default, or close with `onPress`. */
export function SceneBack({ top, onPress, close }: { top: number; onPress?: () => void; close?: boolean }) {
  const router = useRouter()
  const glass = useGlassTint()
  const Icon = close ? X : ArrowLeft
  return (
    <SceneGlass radius={22} className="absolute left-4 size-11" style={{ top: top + 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={close ? 'Close' : 'Back'}
        onPress={onPress ?? (() => router.back())}
        onPressIn={haptic.tap}
        className="size-11 items-center justify-center active:opacity-60"
      >
        <Icon size={20} color={glass.icon} />
      </Pressable>
    </SceneGlass>
  )
}
