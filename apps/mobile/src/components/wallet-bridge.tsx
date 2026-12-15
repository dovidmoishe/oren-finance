import { SeekerConnect } from '@solana-mobile/seeker-connect-react-native'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect } from 'react'
import { useSeekerConnect } from '@/hooks/use-seeker-connect'
import { waitForForeground } from '@/services/foreground'
import { createSeekerConnectAdapter } from '@/services/seeker-connect'
import { detachedSignature, registerWalletAdapter } from '@/services/wallet-service'

/**
 * Registers the wallet with the wallet service. Renders nothing. A certified Seeker wallet goes
 * through Seeker Connect; every other Android wallet uses Mobile Wallet Adapter.
 */
export function WalletBridge() {
  const wallet = useMobileWallet()
  const seeker = useSeekerConnect().data

  useEffect(() => {
    const getMinContextSlot = async () => {
      const { context } = await wallet.client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
      return context.slot
    }

    if (seeker?.certified) {
      registerWalletAdapter(
        createSeekerConnectAdapter(SeekerConnect, { getMinContextSlot, waitForForeground }, seeker.restoredAddress),
      )
      return () => registerWalletAdapter(undefined)
    }

    registerWalletAdapter({
      connect: async () => ({ address: (await wallet.connect()).address }),
      disconnect: wallet.disconnect,
      signInWithMessage: async (buildMessage) => {
        const { address } = await wallet.connect()
        await waitForForeground()
        const message = await buildMessage(address)
        const bytes = new TextEncoder().encode(message)
        const signature = detachedSignature(bytes, await wallet.signMessages(bytes))
        return { address, message, signature }
      },
      signMessage: (message) => wallet.signMessages(message),
      signAndSendTransaction: async (transaction, minContextSlot) => {
        const signature = await wallet.signAndSendTransaction(transaction, minContextSlot)
        return signature as unknown as Uint8Array
      },
      getMinContextSlot,
      currentAddress: () => wallet.account?.address,
    })
    return () => registerWalletAdapter(undefined)
  }, [wallet, seeker])

  return null
}
