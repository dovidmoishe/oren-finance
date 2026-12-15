import type { ReactNode } from 'react'
import { View, useWindowDimensions } from 'react-native'
import Animated, { FadeInDown } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Scene, SceneGlass, SCENES } from '@/components/onboarding/scene'
import { ShellUiThemeStatusBar } from '@/features/shell/ui/shell-ui-theme-status-bar'
import { Mascot } from '@/components/ui/mascot'
import { Text } from '@/components/ui/text'

/**
 * A full screen for when Oren can't show what was asked for: a painting with Oren saying
 * so in a chat bubble, a headline, a line of help, and the ways forward at the bottom.
 * Shared by the not-found and error screens so both feel like the rest of the app.
 */
export function StatusScreen({
  painting,
  says,
  title,
  body,
  detail,
  actions,
}: {
  painting: keyof typeof SCENES
  /** Oren's line in the bubble, in the first person. */
  says: string
  title: string
  body: string
  /** Small print under the body, such as an error message. */
  detail?: string
  actions: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  return (
    <View className="flex-1 bg-background">
      {/* Its own status bar: the error screen can replace the providers that normally set it. */}
      <ShellUiThemeStatusBar />
      <Scene source={SCENES[painting]} height={height * 0.46}>
        <View className="flex-1 justify-center px-5" style={{ paddingTop: insets.top }}>
          <Animated.View entering={FadeInDown.delay(200).duration(450)} className="w-[86%] self-start">
            <SceneGlass radius={22} className="flex-row items-center gap-2.5 py-3 pl-2.5 pr-4">
              <Mascot size={28} />
              <View className="flex-1">
                <Text className="text-[15px] leading-5 text-foreground">{says}</Text>
              </View>
            </SceneGlass>
          </Animated.View>
        </View>
      </Scene>

      <View className="flex-1 justify-between px-6" style={{ paddingBottom: insets.bottom + 12 }}>
        <View className="gap-2 px-1">
          <Text
            accessibilityRole="header"
            className="font-display text-[32px] font-bold leading-[36px] tracking-tight text-foreground"
          >
            {title}
          </Text>
          <Text className="text-[16px] leading-6 text-muted">{body}</Text>
          {detail ? (
            <Text selectable numberOfLines={3} className="pt-2 font-money text-[12px] leading-[17px] text-muted">
              {detail}
            </Text>
          ) : null}
        </View>
        <View className="gap-2.5">{actions}</View>
      </View>
    </View>
  )
}
