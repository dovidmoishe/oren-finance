import { Stack } from 'expo-router/stack'
import { useColors } from '@/components/ui/use-colors'

export const unstable_settings = { initialRouteName: 'welcome' }

export default function OnboardingLayout() {
  const colors = useColors()
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
      <Stack.Screen name="email" />
      <Stack.Screen name="code" />
    </Stack>
  )
}
