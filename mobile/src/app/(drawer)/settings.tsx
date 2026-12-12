import { useState } from 'react'
import { Platform, Pressable, ScrollView, Switch, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { Check, LayoutGrid } from 'lucide-react-native'
import { Button } from '@/components/ui/button'
import { FloatingBar, useFloatingBarSpace } from '@/components/ui/floating-bar'
import { useColors } from '@/components/ui/use-colors'
import { shortAddress } from '@/lib/format'
import { DEMO_MODE } from '@/services/config'
import { haptic, hapticsEnabled, setHapticsEnabled } from '@/services/haptics'
import { useThemeStore } from '@/store/theme-store'
import { useWalletStore } from '@/store/wallet-store'
import { pinWidget } from '@/widget/task-handler'
import type { ThemePreference } from '@/types'

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'Match system' },
]

export default function SettingsScreen() {
  const colors = useColors()
  const preference = useThemeStore((s) => s.preference)
  const setPreference = useThemeStore((s) => s.setPreference)
  const address = useWalletStore((s) => s.address)
  const disconnect = useWalletStore((s) => s.disconnect)
  const space = useFloatingBarSpace()
  const [haptics, setHaptics] = useState(hapticsEnabled)
  const toggleHaptics = (next: boolean) => {
    setHapticsEnabled(next)
    setHaptics(next)
    // Turning it on answers with the feel it just enabled.
    haptic.select()
  }

  return (
    <View className="flex-1 bg-background">
      <ScrollView
        className="flex-1 bg-background"
        contentContainerClassName="gap-6 p-4"
        contentContainerStyle={{ paddingBottom: space }}
      >
        <Section title="Wallet">
          <Text className="text-base text-foreground">{shortAddress(address)}</Text>
          <Text className="text-sm text-muted">{DEMO_MODE ? 'Demo mode · devnet' : 'Mainnet'}</Text>
        </Section>

        <Section title="Appearance">
          {THEMES.map((theme) => (
            <Pressable
              key={theme.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: preference === theme.value }}
              onPress={() => {
                if (preference !== theme.value) haptic.select()
                setPreference(theme.value)
              }}
              className="flex-row items-center justify-between py-2.5"
            >
              <Text className="text-base text-foreground">{theme.label}</Text>
              {preference === theme.value ? <Check size={18} color={colors.foreground} /> : null}
            </Pressable>
          ))}
        </Section>

        <Section title="Feel">
          <View className="flex-row items-center gap-3 py-1.5">
            <View className="flex-1">
              <Text className="text-base text-foreground">Haptics</Text>
              <Text className="text-sm text-muted">A light tap under your finger as you use the app</Text>
            </View>
            <Switch
              accessibilityLabel="Haptics"
              value={haptics}
              onValueChange={toggleHaptics}
              trackColor={{ true: colors.ink, false: colors.borderStrong }}
              thumbColor={colors.panel}
            />
          </View>
        </Section>

        {Platform.OS === 'android' ? (
          <Section title="Home screen">
            <Pressable
              accessibilityRole="button"
              onPress={() => void pinWidget()}
              onPressIn={haptic.tap}
              className="flex-row items-center gap-3 py-2.5 active:opacity-60"
            >
              <LayoutGrid size={18} color={colors.foreground} />
              <View className="flex-1">
                <Text className="text-base text-foreground">Add the Oren widget</Text>
                <Text className="text-sm text-muted">Your stocks and today’s move, on your home screen</Text>
              </View>
            </Pressable>
          </Section>
        ) : null}

        <Button variant="secondary" onPress={() => void disconnect()}>
          Disconnect wallet
        </Button>
      </ScrollView>
      <FloatingBar />
    </View>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-1 rounded-[22px] bg-panel-subtle p-4">
      <Text className="pb-1 text-xs font-medium uppercase tracking-wider text-muted">{title}</Text>
      {children}
    </View>
  )
}
