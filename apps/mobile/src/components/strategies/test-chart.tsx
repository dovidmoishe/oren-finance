import { useState } from 'react'
import { View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { formatUsd } from '@/lib/format'
import { seriesPaths, testSeries } from '@/lib/strategies'
import type { StrategyTestResult } from '@/types/strategies'

const HEIGHT = 150

/** The rules' value next to buying and holding the same assets, day by day. */
export function TestChart({ result }: { result: StrategyTestResult }) {
  const colors = useColors()
  const [width, setWidth] = useState(0)
  const { rules, hold } = testSeries(result)
  const [rulesPath, holdPath] = seriesPaths([rules, hold], width, HEIGHT)

  return (
    <View className="gap-3">
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
        {width ? (
          <Svg width={width} height={HEIGHT}>
            <Path d={holdPath} stroke={colors.muted} strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
            <Path d={rulesPath} stroke={colors.foreground} strokeWidth={2} fill="none" strokeLinejoin="round" />
          </Svg>
        ) : null}
      </View>
      <View className="gap-1.5">
        <Legend dashed={false} color={colors.foreground} label="The rules" value={formatUsd(result.endUsd)} />
        <Legend
          dashed
          color={colors.muted}
          label={`Holding ${result.assets.join(', ')}`}
          value={formatUsd(result.buyAndHoldEndUsd)}
        />
      </View>
    </View>
  )
}

function Legend({ dashed, color, label, value }: { dashed: boolean; color: string; label: string; value: string }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <Svg width={18} height={4}>
        <Path d="M0,2 L18,2" stroke={color} strokeWidth={2} strokeDasharray={dashed ? '4 3' : undefined} />
      </Svg>
      <Text className="flex-1 text-[14px] text-muted">{label}</Text>
      <Text className="font-money text-[15px] font-semibold tabular-nums text-foreground">{value}</Text>
    </View>
  )
}
