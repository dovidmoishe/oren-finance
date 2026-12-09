import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Pressable, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { GlassTarget, useGlassTarget } from 'oren-glass'
import { RotateCcw } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { groupTurns, startsAfterGap, type ChatTurn } from '@/lib/chat-turns'
import { useAgentStore } from '@/store/agent-store'
import { CHAT_HEADER_HEIGHT, ChatHeader } from './chat-header'
import { Composer } from './composer'
import { ChatEmptyState } from './empty-state'
import { TurnView } from './turn-view'

/**
 * The chat surface. Messages are grouped into turns. The newest turn is at least one
 * screen tall, so when you ask something the list scrolls it up under the header and
 * Oren's answer fills in below it, with older turns above. The composer floats in a
 * KeyboardStickyView and reports its height so nothing hides under it.
 */
export function ChatView({ threadId }: { threadId?: string }) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const listRef = useRef<LegendListRef>(null)
  const composerRef = useRef<ComponentRef<typeof View>>(null)
  const [composerHeight, setComposerHeight] = useState(0)
  const [viewportHeight, setViewportHeight] = useState(0)
  // LegendList types the composer ref against the pre-0.88 View class; the host element has measure().
  const { contentInsetEndAdjustment, onComposerLayout } = useKeyboardChatComposerInset(
    listRef,
    composerRef as unknown as Parameters<typeof useKeyboardChatComposerInset>[1],
  )

  const messages = useAgentStore((s) => s.messages)
  const isSending = useAgentStore((s) => s.isSending)
  const isLoadingHistory = useAgentStore((s) => s.isLoadingHistory)
  const error = useAgentStore((s) => s.error)
  const send = useAgentStore((s) => s.send)
  const stop = useAgentStore((s) => s.stop)
  const retry = useAgentStore((s) => s.retry)
  const openThread = useAgentStore((s) => s.openThread)
  const newChat = useAgentStore((s) => s.newChat)
  const { attach: attachGlassTarget, targetId: glassTargetId } = useGlassTarget()
  const headerSpace = insets.top + CHAT_HEADER_HEIGHT + 8
  const turns = useMemo(() => groupTurns(messages), [messages])
  const lastTurnMinHeight = Math.max(0, viewportHeight - headerSpace - composerHeight)

  useEffect(() => {
    if (threadId) void openThread(threadId)
  }, [openThread, threadId])

  // A new question: bring its turn to the top of the screen.
  const turnCount = turns.length
  const previousCount = useRef(turnCount)
  useEffect(() => {
    const grew = turnCount > previousCount.current && previousCount.current > 0
    previousCount.current = turnCount
    if (!grew) return
    const frame = requestAnimationFrame(() => void listRef.current?.scrollToEnd({ animated: true }))
    return () => cancelAnimationFrame(frame)
  }, [turnCount])

  const handleComposerLayout = (event: LayoutChangeEvent) => {
    onComposerLayout(event)
    setComposerHeight(event.nativeEvent.layout.height)
  }

  return (
    <View className="flex-1 bg-background" onLayout={(e) => setViewportHeight(e.nativeEvent.layout.height)}>
      {/* Everything inside the target scrolls behind the glass header and composer. */}
      <GlassTarget ref={attachGlassTarget} className="flex-1">
        <View className="flex-1 bg-background">
          {isLoadingHistory ? (
            <View className="flex-1 items-center justify-center">
              <ActivityIndicator color={colors.muted} />
            </View>
          ) : messages.length === 0 ? (
            <ChatEmptyState bottomInset={composerHeight} onPick={(prompt) => void send(prompt)} />
          ) : (
            <>
              <KeyboardAwareLegendList<ChatTurn>
                ref={listRef}
                data={turns}
                keyExtractor={(t) => t.id}
                renderItem={({ item, index }) => {
                  const isLast = index === turns.length - 1
                  return (
                    <TurnView
                      turn={item}
                      isLast={isLast}
                      showTime={startsAfterGap(turns, index)}
                      minHeight={isLast ? lastTurnMinHeight : undefined}
                      onFollowUp={(prompt) => void send(prompt)}
                    />
                  )
                }}
                extraData={lastTurnMinHeight}
                estimatedItemSize={420}
                initialScrollAtEnd
                keyboardLiftBehavior="whenAtEnd"
                contentInsetEndAdjustment={contentInsetEndAdjustment}
                keyboardDismissMode="interactive"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingTop: headerSpace }}
                ListFooterComponent={error ? <ErrorRow message={error} onRetry={() => void retry()} /> : null}
              />
              <Fade edge="top" height={headerSpace + 20} color={colors.background} />
            </>
          )}
          <Fade edge="bottom" height={composerHeight + 36} color={colors.background} />
        </View>
      </GlassTarget>
      <ChatHeader target={glassTargetId} onNewChat={newChat} />
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} className="absolute inset-x-0 bottom-0">
        <View ref={composerRef} onLayout={handleComposerLayout}>
          <Composer target={glassTargetId} busy={isSending} onSend={(text) => void send(text)} onStop={stop} />
        </View>
      </KeyboardStickyView>
    </View>
  )
}

/** Soft mist at the screen edges so text dissolves under the glass instead of cutting off. */
function Fade({ edge, height, color }: { edge: 'top' | 'bottom'; height: number; color: string }) {
  const { width } = useWindowDimensions()
  const id = `fade-${edge}`
  const solid = edge === 'top' ? 0 : 1
  return (
    <View
      pointerEvents="none"
      className={edge === 'top' ? 'absolute inset-x-0 top-0' : 'absolute inset-x-0 bottom-0'}
      style={{ height }}
    >
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor={color} stopOpacity={solid ? 0 : 1} />
            <Stop offset={solid ? 0.3 : 0.75} stopColor={color} stopOpacity={solid ? 0.85 : 0.97} />
            <Stop offset={1} stopColor={color} stopOpacity={solid ? 1 : 0} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width={width} height={height} fill={`url(#${id})`} />
      </Svg>
    </View>
  )
}

function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  const colors = useColors()
  return (
    <View className="mx-5 mb-4 flex-row items-center gap-3 rounded-[18px] border border-border bg-panel-subtle px-4 py-3">
      <Text className="flex-1 text-[14px] text-foreground">{message}</Text>
      <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8} className="flex-row items-center gap-1">
        <RotateCcw size={14} color={colors.foreground} />
        <Text className="text-[14px] font-semibold text-foreground">Retry</Text>
      </Pressable>
    </View>
  )
}
