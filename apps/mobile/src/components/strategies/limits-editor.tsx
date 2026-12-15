import { Switch, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { LIMIT_BOUNDS } from '@/lib/strategies'
import { haptic } from '@/services/haptics'
import type { RunLimitsDoc } from '@/types/strategies'
import { NumberField } from './number-field'

/** The run's limits as plain numbers. Oren enforces them, not the strategy, and checks them again. */
export function LimitsEditor({
  value,
  maxCostBudgetPct,
  onChange,
  disabled,
}: {
  value: RunLimitsDoc
  maxCostBudgetPct: number
  onChange: (next: RunLimitsDoc) => void
  disabled?: boolean
}) {
  const colors = useColors()
  const set = <K extends keyof RunLimitsDoc>(key: K, next: RunLimitsDoc[K]) => onChange({ ...value, [key]: next })
  const daily = value.maxDailyLossPct

  return (
    <View className="gap-4">
      <NumberField
        label="Stop after a fall from the peak of"
        value={value.maxDrawdownPct}
        {...LIMIT_BOUNDS.maxDrawdownPct}
        step={1}
        unit="%"
        disabled={disabled}
        onChange={(next) => set('maxDrawdownPct', next)}
      />
      <View className="gap-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 text-[15px] text-foreground">Stop after a one-day fall</Text>
          <Switch
            accessibilityLabel="Stop after a one-day fall"
            disabled={disabled}
            value={daily !== null}
            onValueChange={(on) => {
              haptic.select()
              set('maxDailyLossPct', on ? 10 : null)
            }}
            trackColor={{ true: colors.ink, false: colors.borderStrong }}
            thumbColor={colors.panel}
          />
        </View>
        {daily !== null ? (
          <NumberField
            label="One-day fall of"
            value={daily}
            {...LIMIT_BOUNDS.maxDailyLossPct}
            step={1}
            unit="%"
            disabled={disabled}
            onChange={(next) => set('maxDailyLossPct', next)}
          />
        ) : null}
      </View>
      <NumberField
        label="Most of the money in one asset"
        value={value.maxPositionPct}
        {...LIMIT_BOUNDS.maxPositionPct}
        step={5}
        unit="%"
        disabled={disabled}
        onChange={(next) => set('maxPositionPct', next)}
      />
      <NumberField
        label="Largest single buy"
        value={value.maxOrderUsd}
        {...LIMIT_BOUNDS.maxOrderUsd}
        step={100}
        unit="USD"
        disabled={disabled}
        onChange={(next) => set('maxOrderUsd', next)}
      />
      <NumberField
        label="Trading costs allowed a year"
        value={value.maxCostPctPerYear}
        min={0.1}
        max={maxCostBudgetPct}
        step={0.1}
        unit="% of the money"
        disabled={disabled}
        onChange={(next) => set('maxCostPctPerYear', next)}
      />
      <NumberField
        label="Widest spread it may pay"
        value={value.maxRoundTripBps / 100}
        min={LIMIT_BOUNDS.maxRoundTripBps.min / 100}
        max={LIMIT_BOUNDS.maxRoundTripBps.max / 100}
        step={0.05}
        unit="% round trip"
        disabled={disabled}
        onChange={(next) => set('maxRoundTripBps', Math.round(next * 100))}
      />
      <Text className="text-[13px] leading-[18px] text-muted">
        A sell is never blocked by a limit. Breaking the fall limits sells everything and stops the run until you set
        new limits.
      </Text>
    </View>
  )
}
