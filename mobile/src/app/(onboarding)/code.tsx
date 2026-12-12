import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, View, useWindowDimensions } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { CodeInput } from '@/components/onboarding/code-input'
import { Scene, SCENES } from '@/components/onboarding/scene'
import { SceneBack } from '@/components/onboarding/scene-back'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { PRIVY_ENABLED } from '@/services/config'
import { useWalletStore } from '@/store/wallet-store'

const RESEND_SECONDS = 60

export default function CodeScreen() {
  const { email } = useLocalSearchParams<{ email: string }>()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const colors = useColors()
  const [code, setCode] = useState('')
  const [wait, setWait] = useState(RESEND_SECONDS)
  const verifying = useWalletStore((s) => s.pending === 'code')
  const error = useWalletStore((s) => s.error)
  const verifyCode = useWalletStore((s) => s.verifyCode)
  const sendCode = useWalletStore((s) => s.sendCode)
  const clearError = useWalletStore((s) => s.clearError)

  useEffect(() => {
    if (wait <= 0) return
    const timer = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])

  const submit = async (value: string) => {
    await verifyCode(email, value)
    // On success the router guard moves on to setup; on failure clear the boxes for another try.
    if (useWalletStore.getState().error) setCode('')
  }

  const resend = async () => {
    setCode('')
    if (await sendCode(email)) setWait(RESEND_SECONDS)
  }

  return (
    <View className="flex-1 bg-background">
      <Scene source={SCENES.lake} height={height * 0.3} focus="left">
        <SceneBack top={insets.top} />
      </Scene>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-between px-6">
        <View className="gap-2 px-1">
          <Text className="font-display text-[28px] font-bold tracking-tight text-foreground">Check your email</Text>
          <Text className="text-[16px] leading-6 text-muted">
            Enter the code we sent to <Text className="text-[16px] font-medium text-foreground">{email}</Text>.
            {PRIVY_ENABLED ? '' : ' Demo mode accepts any six digits.'}
          </Text>
          <View className="mt-5">
            <CodeInput
              value={code}
              onChange={(next) => {
                setCode(next)
                if (error) clearError()
              }}
              onComplete={(value) => void submit(value)}
              error={Boolean(error)}
              disabled={verifying}
            />
          </View>
          <View className="h-6 flex-row items-center gap-2 px-1">
            {verifying ? (
              <>
                <ActivityIndicator size="small" color={colors.muted} />
                <Text className="text-[14px] text-muted">Checking</Text>
              </>
            ) : error ? (
              <Text className="text-[14px] text-negative">{error}</Text>
            ) : null}
          </View>
        </View>
        <View className="items-center pt-4" style={{ paddingBottom: insets.bottom + 16 }}>
          <Pressable
            accessibilityRole="button"
            disabled={wait > 0 || verifying}
            onPress={() => void resend()}
            hitSlop={8}
            className="active:opacity-60"
          >
            <Text className={wait > 0 ? 'text-[15px] text-muted' : 'text-[15px] font-semibold text-brand-text'}>
              {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}
