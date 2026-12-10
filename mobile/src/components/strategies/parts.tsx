import type { ReactNode } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Check as CheckIcon, Sparkles, TriangleAlert } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { useStrategyAccess } from '@/store/strategies-queries'
import { RUN_STATUS_LABEL } from '@/lib/strategies'
import type { RulesCard, RunStatus } from '@/types/strategies'

type Tone = 'neutral' | 'brand' | 'positive' | 'negative' | 'warning'

const PILL: Record<Tone, { box: string; text: string }> = {
  neutral: { box: 'bg-default', text: 'text-muted' },
  brand: { box: 'bg-brand-soft', text: 'text-brand-text' },
  positive: { box: 'bg-positive-soft', text: 'text-positive' },
  negative: { box: 'bg-negative-soft', text: 'text-negative' },
  warning: { box: 'bg-warning-soft', text: 'text-warning' },
}

export function Pill({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <View className={cn('self-start rounded-full px-2.5 py-1', PILL[tone].box)}>
      <Text className={cn('text-[12px] font-semibold', PILL[tone].text)}>{children}</Text>
    </View>
  )
}

const RUN_TONE: Record<RunStatus, Tone> = { running: 'positive', held: 'warning', ended: 'neutral' }

export function RunStatusPill({ status }: { status: RunStatus }) {
  return <Pill tone={RUN_TONE[status]}>{RUN_STATUS_LABEL[status]}</Pill>
}

/** A titled block on the soft panel, like Settings. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string
  aside?: string
  children: ReactNode
  className?: string
}) {
  return (
    <View className={cn('gap-3 rounded-[22px] bg-panel-subtle p-4', className)}>
      <View className="gap-0.5">
        <Text className="font-display text-[17px] font-bold tracking-tight text-foreground">{title}</Text>
        {aside ? <Text className="text-[13px] text-muted">{aside}</Text> : null}
      </View>
      {children}
    </View>
  )
}

/** One label and value on a line, the value in the money face. */
export function StatRow({ label, value, tone }: { label: string; value: string; tone?: 'positive' | 'negative' }) {
  return (
    <View className="flex-row items-baseline justify-between gap-4 py-1">
      <Text className="flex-1 text-[15px] text-muted">{label}</Text>
      <Text
        className={cn(
          'font-money text-[15px] font-semibold tabular-nums',
          tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-foreground',
        )}
      >
        {value}
      </Text>
    </View>
  )
}

export function Notice({ tone = 'warning', children }: { tone?: 'warning' | 'negative'; children: ReactNode }) {
  const colors = useColors()
  return (
    <View
      className={cn(
        'flex-row gap-2.5 rounded-[16px] p-3.5',
        tone === 'warning' ? 'bg-warning-soft' : 'bg-negative-soft',
      )}
    >
      <TriangleAlert size={16} color={tone === 'warning' ? colors.warning : colors.negative} />
      <View className="flex-1 gap-1">{children}</View>
    </View>
  )
}

export function Loading() {
  const colors = useColors()
  return (
    <View className="flex-1 items-center justify-center bg-background">
      <ActivityIndicator color={colors.muted} />
    </View>
  )
}

export function EmptyState({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  const colors = useColors()
  return (
    <View className="flex-1 items-center justify-center gap-3 bg-background px-8">
      <View className="size-12 items-center justify-center rounded-full bg-brand-soft">
        <Sparkles size={22} color={colors.brand} />
      </View>
      <Text className="text-center font-display text-[20px] font-bold tracking-tight text-foreground">{title}</Text>
      <Text className="text-center text-[15px] text-muted">{body}</Text>
      {children}
    </View>
  )
}

/** Shows strategy screens only to accounts they are open to; everything else 404s anyway. */
export function StrategyGate({ children }: { children: ReactNode }) {
  const access = useStrategyAccess()
  if (access.isPending) return <Loading />
  if (access.error) return <EmptyState title="Could not load" body={access.error.message} />
  if (!access.data)
    return <EmptyState title="Strategies aren’t open yet" body="They’re being tried with a few accounts first." />
  return <>{children}</>
}

const pct = (value: number | null, digits = 0) => (value === null ? '—' : `${value.toFixed(digits)}%`)

/**
 * What a user reads and approves before a strategy runs: what it does, how it departs from
 * the idea, the conditions every decision reports, and how it behaved since 2000.
 */
export function RulesCardView({ card, maxCostBudgetPct }: { card: RulesCard; maxCostBudgetPct?: number }) {
  const colors = useColors()
  const b = card.behaviour
  const overBudget = maxCostBudgetPct !== undefined && b.costPctPerYear !== null && b.costPctPerYear > maxCostBudgetPct
  return (
    <View className="gap-4 rounded-[24px] border border-border bg-panel p-5">
      <View className="gap-2">
        <Pill tone={card.gatesPassed ? 'positive' : 'neutral'}>
          {card.gatesPassed ? 'Passed every check' : 'Not checked'}
        </Pill>
        <Text className="text-[16px] leading-[23px] text-foreground">{card.summary}</Text>
      </View>

      {card.changesFromThesis.length ? (
        <View className="gap-1.5">
          <Text className="text-[13px] font-semibold uppercase tracking-wider text-muted">
            What it changed from your idea
          </Text>
          {card.changesFromThesis.map((change) => (
            <Text key={change} className="text-[15px] leading-[21px] text-foreground">
              · {change}
            </Text>
          ))}
        </View>
      ) : null}

      {card.checks.length ? (
        <View className="gap-1.5">
          <Text className="text-[13px] font-semibold uppercase tracking-wider text-muted">Every decision reports</Text>
          {card.checks.map((check) => (
            <View key={check} className="flex-row items-start gap-2">
              <View className="mt-0.5">
                <CheckIcon size={14} color={colors.brand} strokeWidth={2.5} />
              </View>
              <Text className="flex-1 text-[15px] leading-[21px] text-foreground">{check}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="flex-row gap-2">
        <Metric
          label="Worst drop since 2000"
          value={pct(b.worstDropPct)}
          note={`Holding: ${pct(b.buyAndHoldWorstDropPct)}`}
        />
        <Metric label="Invested" value={pct(b.investedPct)} note="of the time" />
      </View>
      <View className="flex-row gap-2">
        <Metric label="Trades a year" value={b.changesPerYear === null ? '—' : b.changesPerYear.toFixed(0)} />
        <Metric label="Trading costs" value={pct(b.costPctPerYear, 2)} note="a year" />
      </View>

      {overBudget ? (
        <Notice>
          <Text className="text-[14px] text-foreground">
            Its backtest spent more on trading than your {maxCostBudgetPct}% budget, so it will skip buys once the
            budget is used.
          </Text>
        </Notice>
      ) : null}
      {card.warnings.map((warning) => (
        <Notice key={warning}>
          <Text className="text-[14px] text-foreground">{warning}</Text>
        </Notice>
      ))}
      <Text className="text-[12px] leading-[17px] text-muted">
        Backtests describe how the rules behaved in the past. They are not a promise of returns.
      </Text>
    </View>
  )
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <View className="flex-1 gap-1 rounded-[16px] bg-panel-subtle p-3">
      <Text className="text-[12px] text-muted">{label}</Text>
      <Text className="font-money text-[20px] font-semibold tabular-nums tracking-tight text-foreground">{value}</Text>
      {note ? <Text className="text-[12px] text-muted">{note}</Text> : null}
    </View>
  )
}
