import { transact } from '@solana-mobile/mobile-wallet-adapter-protocol-kit'
import { getAddressCodec, getBase64Encoder } from '@solana/kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useEffect } from 'react'
import { APP_IDENTITY, SOLANA_CHAIN } from '@/services/config'
import { registerWalletAdapter } from '@/services/wallet-service'

const addressFromBase64 = (encoded: string) => getAddressCodec().decode(getBase64Encoder().encode(encoded)).toString()

/** Registers Mobile Wallet Adapter with the wallet service. Renders nothing. */
export function WalletBridge() {
  const wallet = useMobileWallet()

  useEffect(() => {
    registerWalletAdapter({
      connect: async () => ({ address: (await wallet.connect()).address }),
      disconnect: wallet.disconnect,
      signInWithMessage: async (buildMessage) =>
        await transact(async (session) => {
          const auth = await session.authorize({ identity: APP_IDENTITY, chain: SOLANA_CHAIN })
          const account = auth.accounts[0]
          const address = addressFromBase64(account.address)
          const message = await buildMessage(address)
          const [signature] = await session.signMessages({
            addresses: [account.address],
            payloads: [new TextEncoder().encode(message)],
          })
          return { address, message, signature }
        }),
      signMessage: (message) => wallet.signMessage(message),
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
