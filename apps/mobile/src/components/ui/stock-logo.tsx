import { Image, View } from 'react-native'
import { cn } from 'heroui-native/utils'
import { Text } from './text'

/** Company logo, or the ticker's first letters on a neutral tile when there is none. */
export function StockLogo({
  ticker,
  uri,
  size = 40,
  className,
}: {
  ticker: string
  uri?: string
  size?: number
  className?: string
}) {
  const box = { width: size, height: size, borderRadius: size * 0.3 }
  if (uri) return <Image source={{ uri }} style={box} className={cn('bg-default', className)} />
  return (
    <View style={box} className={cn('items-center justify-center bg-ink', className)}>
      <Text className="font-semibold text-ink-foreground" style={{ fontSize: size * 0.34 }}>
        {ticker.slice(0, 2)}
      </Text>
    </View>
  )
}
