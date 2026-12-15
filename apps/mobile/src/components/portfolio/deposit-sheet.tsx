import { useState } from 'react'
import { Share, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { haptic } from '@/services/haptics'

/** Your wallet address to send USDC to, with Copy and Share. Nothing here moves money. */
export function DepositSheet({ open, address, onClose }: { open: boolean; address: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await Clipboard.setStringAsync(address)
    haptic.success()
    setCopied(true)
  }
  const close = () => {
    setCopied(false)
    onClose()
  }
  return (
    <Sheet open={open} onClose={close}>
      <Text className="font-display text-[24px] font-bold tracking-tight text-foreground">Add money</Text>
      <Text className="mt-1 text-[15px] leading-[22px] text-muted">
        Send USDC on Solana to your Oren wallet. Use the Solana network only. Deposits are public on Solana.
      </Text>
      <View className="mt-4 rounded-[18px] border border-border bg-panel px-4 py-3.5">
        <Text className="text-[12px] text-muted">Your wallet</Text>
        <Text selectable className="mt-1 font-money text-[15px] leading-[22px] text-foreground">
          {address}
        </Text>
      </View>
      <View className="mt-4 gap-2.5">
        <Button onPress={() => void copy()}>{copied ? 'Copied' : 'Copy address'}</Button>
        <Button variant="secondary" onPress={() => void Share.share({ message: address })}>
          Share
        </Button>
      </View>
    </Sheet>
  )
}
