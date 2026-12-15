import { Image } from 'react-native'

const mark = require('@/assets/images/oren-mark.png')

/** The Oren mark from apps/web/public, clipped round so its light ground works in dark mode. */
export function Mascot({ size = 56 }: { size?: number }) {
  return (
    <Image source={mark} accessibilityLabel="Oren" className="rounded-full" style={{ width: size, height: size }} />
  )
}
