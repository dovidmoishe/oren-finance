import { address } from '@solana/kit'
import { useEffect } from 'react'
import { DEMO_MODE } from '@/services/config'
import { registerWalletAdapter } from '@/services/wallet-service'

// Mobile Wallet Adapter is Android-only. On iOS the app runs as a UI preview in demo mode:
// this stand-in "signs" with zeroed bytes so screens can be tested; nothing is broadcast.
const PREVIEW_ADDRESS = address('6M8P5j6hysHdkvyxAqoevgTqN9HR21P4pGJNatMj4Q9V')
const zeros = () => new Uint8Array(64)

export function WalletBridge() {
  useEffect(() => {
    if (!DEMO_MODE) return
    let connected = false
    registerWalletAdapter({
      connect: async () => {
        connected = true
        return { address: PREVIEW_ADDRESS }
      },
      disconnect: async () => {
        connected = false
      },
      // iOS has no Mobile Wallet Adapter; the preview "signs" so the demo flow can be tested.
      signInWithMessage: async (buildMessage) => {
        connected = true
        return { address: PREVIEW_ADDRESS, message: await buildMessage(PREVIEW_ADDRESS), signature: zeros() }
      },
      signMessage: async () => zeros(),
      signAndSendTransaction: async () => {
        throw new Error('Signing transactions needs Mobile Wallet Adapter on Android.')
      },
      getMinContextSlot: async () => 0n,
      currentAddress: () => (connected ? PREVIEW_ADDRESS : undefined),
    })
    return () => registerWalletAdapter(undefined)
  }, [])
  return null
}
