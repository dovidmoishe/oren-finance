import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check as CheckIcon, X } from 'lucide-react-native'
import { cn } from 'heroui-native/utils'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { haptic } from '@/services/haptics'
import { Notice } from '@/components/strategies/parts'
import { Disclosure, DisclosureGroup } from '@/components/strategies/disclosure'
import { nowSentences } from '@/lib/agents'
import { checkReading } from '@/lib/strategies'
import type { StrategyRunView } from '@/types/strategies'

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

const ACTIVITY_SHOWN = 5

function Heading({ children }: { children: string }) {
  return <Text className="font-display text-[20px] font-bold tracking-tight text-foreground">{children}</Text>
}

/** What the agent holds and when it checks next, with the checks behind its last decision under Why. */
export function AgentNow({ run }: { run: StrategyRunView }) {
  const colors = useColors()
  const checks = run.decision?.checks ?? []
  const met = checks.filter((c) => c.pass).length
  return (
    <View className="gap-3">
      <Heading>Now</Heading>
      <Text className="text-[17px] leading-[25px] text-foreground">{nowSentences(run, when).join(' ')}</Text>
      {run.holdReasons.length ? (
        <Notice>
          {run.holdReasons.map((reason) => (
            <Text key={reason} className="text-[14px] leading-[20px] text-foreground">
              {reason}
            </Text>
          ))}
        </Notice>
      ) : null}
      {checks.length ? (
        <DisclosureGroup>
          <Disclosure first title="Why" detail={`${met} of ${checks.length} met`}>
            {checks.map((check) => {
              const reading = checkReading(check)
              return (
                <View key={check.id} className="flex-row items-start gap-2.5">
                  <View
                    className={cn(
                      'mt-0.5 size-5 items-center justify-center rounded-full',
                      check.pass ? 'bg-positive-soft' : 'bg-default',
                    )}
                  >
                    {check.pass ? (
                      <CheckIcon size={12} color={colors.positive} strokeWidth={3} />
                    ) : (
                      <X size={12} color={colors.muted} strokeWidth={3} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className="text-[15px] text-foreground">{check.label}</Text>
                    {reading ? <Text className="text-[13px] text-muted">{reading}</Text> : null}
                  </View>
                </View>
              )
            })}
          </Disclosure>
        </DisclosureGroup>
      ) : null}
    </View>
  )
}

/** Everything the agent did, newest first, in the words it recorded at the time. */
export function AgentActivity({ run }: { run: StrategyRunView }) {
  const [all, setAll] = useState(false)
  const events = run.events.filter((e) => e.type !== 'summary')
  if (!events.length) return null
  const shown = all ? events : events.slice(0, ACTIVITY_SHOWN)
  return (
    <View className="gap-4">
      <Heading>Activity</Heading>
      <View>
        {shown.map((event, index) => (
          <EventRow
            key={event.id}
            at={event.at}
            text={event.explanation}
            latest={index === 0}
            last={index === shown.length - 1}
          />
        ))}
      </View>
      {events.length > ACTIVITY_SHOWN ? (
        <Pressable
          accessibilityRole="button"
          onPressIn={haptic.tap}
          onPress={() => setAll((v) => !v)}
          className="min-h-11 justify-center self-start active:opacity-60"
        >
          <Text className="text-[14px] font-semibold text-foreground">
            {all ? 'Show less' : `Show all ${events.length}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** One thing the agent did, on a quiet timeline. Long explanations open to full length on a tap. */
function EventRow({ at, text, latest, last }: { at: string; text: string; latest: boolean; last: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen((value) => !value)}
      className="flex-row gap-3.5 active:opacity-70"
    >
      <View className="w-2.5 items-center pt-[7px]">
        <View className={cn('size-2.5 rounded-full', latest ? 'bg-brand' : 'bg-border-strong')} />
        {last ? null : <View className="mt-1.5 w-px flex-1 bg-border" />}
      </View>
      <View className={cn('flex-1 gap-0.5', !last && 'pb-5')}>
        <Text numberOfLines={open ? undefined : 3} className="text-[15px] leading-[21px] text-foreground">
          {text}
        </Text>
        <Text className="text-[12px] text-muted">{when(at)}</Text>
      </View>
    </Pressable>
  )
}
