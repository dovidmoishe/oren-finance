import { SeekerConnectButton } from '@solana-mobile/seeker-connect-react-native'
import { Wallet } from 'lucide-react-native'
import { useColorScheme } from 'react-native'
import { Button } from '@/components/ui/button'
import { useColors } from '@/components/ui/use-colors'
import { useSeekerConnect } from '@/hooks/use-seeker-connect'

interface WalletSignInButtonProps {
  loading: boolean
  disabled: boolean
  onPress: () => void
}

/**
 * On a Seeker, the native "Sign in with Seeker" button; its own dialogs show progress and errors.
 * Other Android wallets keep Oren's button over Mobile Wallet Adapter.
 */
export function WalletSignInButton({ loading, disabled, onPress }: WalletSignInButtonProps) {
  const colors = useColors()
  const scheme = useColorScheme()
  const certified = useSeekerConnect().data?.certified

  if (certified) {
    return (
      <SeekerConnectButton
        variant="sign-in"
        theme={scheme === 'dark' ? 'dark' : 'light'}
        enabled={!disabled}
        onPress={onPress}
        // A native view React Native cannot measure: it needs an explicit height, 56 by design.
        style={{ height: 56 }}
      />
    )
  }

  return (
    <Button
      icon={<Wallet size={19} color={colors.inkForeground} />}
      loading={loading}
      disabled={disabled}
      onPress={onPress}
    >
      Connect Solana wallet
    </Button>
  )
}
