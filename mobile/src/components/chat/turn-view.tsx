import { memo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { haptic } from '@/services/haptics'
import { cn } from 'heroui-native/utils'
import Animated, { Easing, FadeIn, FadeInDown } from 'react-native-reanimated'
import { AgentAvatar } from '@/components/agents/agent-avatar'
import { ArtifactList } from '@/components/cards/artifact-list'
import { Mascot } from '@/components/ui/mascot'
import { ShimmerText } from '@/components/ui/shimmer-text'
import { Text } from '@/components/ui/text'
import { followUpsFor, replyStatus, type ChatTurn } from '@/lib/chat-turns'
import { AgentChip } from './agent-picker'
import { spansWidth } from './reply-bubbles'
import { BubbleContent, useReplyBubbles } from './rich-text'
import type { AgentDisplayMessage } from '@/types'

const AVATAR = 24
/** Cards and captions line up with the bubble, past the avatar. */
const BUBBLE_INSET = 'ml-8 mr-6'

/**
 * A question and Oren's reply as message bubbles. The newest turn fills the screen,
 * so a new question lands right under the header and the reply grows below it.
 */
export const TurnView = memo(function TurnView({
  turn,
  minHeight,
  isLast,
  showTime,
  onFollowUp,
}: {
  turn: ChatTurn
  minHeight?: number
  isLast: boolean
  /** Messages-style: the time shows at the start and after a quiet gap, not on every turn. */
  showTime: boolean
  onFollowUp: (prompt: string) => void
}) {
  const reply = turn.replies[turn.replies.length - 1]
  const done = reply && !reply.streaming && !reply.interrupted
  const followUps = isLast && done ? followUpsFor(reply.artifacts ?? []) : []
  const stamp = turn.question?.createdAt ?? reply?.createdAt

  return (
    <View className="px-3 pb-4 pt-2" style={minHeight ? { minHeight } : undefined}>
      {showTime && stamp ? (
        <Text className="mb-2.5 text-center text-[11px] font-medium text-muted">{timeLabel(stamp)}</Text>
      ) : null}
      {turn.question ? (
        <Animated.View entering={SEND} className="items-end gap-1 pl-14">
          {turn.question.agent ? <AgentChip agent={turn.question.agent} /> : null}
          <CopyablePress text={turn.question.content}>
            <View style={tails.mine} className="bg-ink px-3.5 py-[7px]">
              <Text className="text-[16px] leading-[22px] text-ink-foreground">{turn.question.content}</Text>
            </View>
          </CopyablePress>
        </Animated.View>
      ) : null}
      {turn.replies.map((message, index) => (
        <Reply key={message.id} message={message} continued={index > 0} last={index === turn.replies.length - 1} />
      ))}
      {followUps.length ? (
        <Animated.View entering={FadeIn.delay(150).duration(300)} className="-mx-3 mt-2.5">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5 pl-11 pr-3">
            {followUps.map((f) => (
              <Pressable
                key={f.label}
                accessibilityRole="button"
                onPress={() => onFollowUp(f.prompt)}
                onPressIn={haptic.tap}
                className="h-8 justify-center rounded-full bg-default px-3 active:opacity-70"
              >
                <Text className="text-[13px] font-medium text-foreground">{f.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </Animated.View>
      ) : null}
    </View>
  )
})

/** A sent question rises into place once, eased out with no overshoot. */
const SEND = FadeInDown.duration(240).easing(Easing.out(Easing.cubic))

/**
 * `continued`: a later message in the same answer, which sits as close as its bubbles do.
 * Only the `last` message carries the avatar and the tail, so the answer reads as one run.
 * A reply from a tagged agent carries its monogram and name instead of Oren's.
 */
function Reply({ message, continued, last }: { message: AgentDisplayMessage; continued?: boolean; last?: boolean }) {
  const typing = message.streaming && !message.content
  const status = replyStatus(message)
  const hasCards = Boolean(message.artifacts?.length)
  const bubbles = useReplyBubbles(message.content)
  const agent = message.agent
  return (
    <View className={continued ? 'mt-0.5' : 'mt-2'}>
      {agent && !continued ? (
        <View className="mb-1 ml-8 flex-row items-center gap-1.5">
          <Text numberOfLines={1} className="shrink text-[12px] font-semibold text-foreground">
            {agent.name}
          </Text>
          <Text className="text-[11px] text-muted">agent</Text>
        </View>
      ) : null}
      <View className={cn('flex-row gap-2 pr-10', typing ? 'items-center' : 'items-end')}>
        <View className={last ? undefined : 'opacity-0'}>
          {agent ? <AgentAvatar name={agent.name} seed={agent.id} size={AVATAR} /> : <Mascot size={AVATAR} />}
        </View>
        {typing ? (
          // Before any words: the step, or "Thinking", shimmering beside the avatar with no bubble.
          <View className="shrink px-1">{status ? <ShimmerText key={status} text={status} /> : null}</View>
        ) : (
          // Like Messages, a long answer arrives as a few bubbles; only the last has the tail.
          <View className="flex-1 gap-0.5">
            {bubbles.map((blocks, index) => (
              <Animated.View
                key={index}
                entering={FadeIn.duration(200)}
                className={spansWidth(blocks) ? 'self-stretch' : 'self-start'}
              >
                <CopyablePress text={message.content}>
                  <View
                    style={last && index === bubbles.length - 1 ? tails.oren : tails.none}
                    className="bg-bubble px-3.5 py-[7px]"
                  >
                    <BubbleContent blocks={blocks} />
                  </View>
                </CopyablePress>
              </Animated.View>
            ))}
          </View>
        )}
      </View>
      <View className={BUBBLE_INSET}>
        {status && !typing ? (
          <View className="mt-1.5 px-1">
            <ShimmerText key={status} text={status} />
          </View>
        ) : null}
        {message.interrupted ? <Text className="mt-1.5 px-1 text-[12px] text-muted">Stopped</Text> : null}
        {hasCards ? <ArtifactList artifacts={message.artifacts ?? []} /> : null}
      </View>
    </View>
  )
}

/** Long-press a bubble to copy it, as in Messages. */
function CopyablePress({ text, children }: { text: string; children: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await Clipboard.setStringAsync(text.replace(/\*\*/g, ''))
    haptic.grab()
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return (
    <Pressable
      accessibilityHint="Long press to copy"
      onLongPress={() => void copy()}
      delayLongPress={350}
      className="active:opacity-80"
    >
      {children}
      {copied ? (
        <Animated.Text entering={FadeIn.duration(150)} className="mt-1 px-1 font-sans text-[12px] text-muted">
          Copied
        </Animated.Text>
      ) : null}
    </Pressable>
  )
}

function timeLabel(iso: string) {
  const date = new Date(iso)
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return `Today ${time}`
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${time}`
}

/**
 * Message tails. Every corner is set on its own: mixing borderRadius with one corner
 * override renders square corners on iOS, and Uniwind drops single-corner classes.
 */
const tails = StyleSheet.create({
  mine: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 5 },
  oren: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderBottomLeftRadius: 5 },
  none: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderBottomLeftRadius: 18 },
})
