import { useState } from 'react'
import { View, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Scene, SCENES } from '@/components/onboarding/scene'
import { SceneBack } from '@/components/onboarding/scene-back'
import { Button } from '@/components/ui/button'
import { Text, TextInput } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useWalletStore } from '@/store/wallet-store'

const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim())

export default function EmailScreen() {
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const router = useRouter()
  const colors = useColors()
  const [email, setEmail] = useState('')
  const pending = useWalletStore((s) => s.pending === 'email')
  const error = useWalletStore((s) => s.error)
  const sendCode = useWalletStore((s) => s.sendCode)
  const clearError = useWalletStore((s) => s.clearError)
  const valid = looksLikeEmail(email)

  const submit = async () => {
    if (!valid || pending) return
    if (await sendCode(email)) router.push({ pathname: '/code', params: { email: email.trim().toLowerCase() } })
  }

  return (
    <View className="flex-1 bg-background">
      <Scene source={SCENES.lake} height={height * 0.3} focus="left">
        <SceneBack top={insets.top} />
      </Scene>
      <KeyboardAvoidingView behavior="padding" className="flex-1 justify-between px-6">
        <View className="gap-2 px-1">
          <Text className="font-display text-[28px] font-bold tracking-tight text-foreground">What is your email?</Text>
          <Text className="text-[16px] leading-6 text-muted">We will send you a 6-digit code.</Text>
          <TextInput
            value={email}
            onChangeText={(text) => {
              setEmail(text)
              if (error) clearError()
            }}
            placeholder="you@example.com"
            placeholderTextColor={colors.muted}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            keyboardType="email-address"
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            className="mt-5 h-14 rounded-[18px] border border-border bg-panel-subtle px-4 text-[17px] text-foreground"
          />
          {error ? <Text className="px-1 text-[14px] text-negative">{error}</Text> : null}
        </View>
        <View style={{ paddingBottom: insets.bottom + 12 }} className="pt-4">
          <Button loading={pending} disabled={!valid} onPress={() => void submit()}>
            Send code
          </Button>
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}
