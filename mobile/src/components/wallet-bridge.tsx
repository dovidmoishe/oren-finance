import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect } from 'react'
import { waitForForeground } from '@/services/foreground'
import { detachedSignature, registerWalletAdapter } from '@/services/wallet-service'

/** Registers Mobile Wallet Adapter with the wallet service. Renders nothing. */
export function WalletBridge() {
  const wallet = useMobileWallet()

  useEffect(() => {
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
      getMinContextSlot: async () => {
        const { context } = await wallet.client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send()
        return context.slot
      },
      currentAddress: () => wallet.account?.address,
    })
    return () => registerWalletAdapter(undefined)
  }, [wallet])

  return null
}
