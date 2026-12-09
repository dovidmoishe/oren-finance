import { useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Image, Pressable, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { captureRef } from 'react-native-view-shot'
import * as Sharing from 'expo-sharing'
import * as Haptics from 'expo-haptics'
import { Share2 } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { PAINTINGS, StockShareCard, type Painting } from '@/components/share/stock-share-card'
import { Button } from '@/components/ui/button'
import { useColors } from '@/components/ui/use-colors'
import { useStock, useStockChart } from '@/store/stock-queries'

const CHOICES = Object.keys(PAINTINGS) as Painting[]

/** Preview of the share image, a painting picker and the system share sheet. */
export default function ShareScreen() {
  const { assetId } = useLocalSearchParams<{ assetId: string }>()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const card = useRef<ComponentRef<typeof View>>(null)
  const [painting, setPainting] = useState<Painting>('valley')
  const [sharing, setSharing] = useState(false)
  const { data: stock } = useStock(assetId)
  const { data: candles } = useStockChart(assetId, '1D')

  const share = async () => {
    if (!card.current || !stock) return
    setSharing(true)
    try {
      const uri = await captureRef(card, { format: 'png', quality: 1, result: 'tmpfile' })
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: `Share ${stock.ticker}`, UTI: 'public.png' })
    } finally {
      setSharing(false)
    }
  }

  return (
    <View className="gap-5 bg-background px-5 pt-6" style={{ paddingBottom: insets.bottom + 16 }}>
      <View className="overflow-hidden rounded-[28px] bg-panel-subtle">
        {stock && candles ? (
          <StockShareCard ref={card} stock={stock} closes={candles.map((c) => c.close)} painting={painting} />
        ) : (
          <View className="aspect-[4/5] w-full items-center justify-center">
            <ActivityIndicator color={colors.muted} />
          </View>
        )}
      </View>

      <View className="flex-row items-center justify-center gap-3">
        {CHOICES.map((choice) => (
          <Pressable
            key={choice}
            accessibilityRole="radio"
            accessibilityLabel={`${choice} painting`}
            accessibilityState={{ checked: choice === painting }}
            onPress={() => {
              setPainting(choice)
              void Haptics.selectionAsync()
            }}
            className={cn('rounded-full border-2 p-0.5', choice === painting ? 'border-ink' : 'border-transparent')}
          >
            <Image source={PAINTINGS[choice].source} className="size-9 rounded-full" />
          </Pressable>
        ))}
      </View>

      <Button
        onPress={() => void share()}
        loading={sharing}
        disabled={!stock || !candles}
        icon={<Share2 size={18} color={colors.inkForeground} />}
      >
        Share
      </Button>
    </View>
  )
}
