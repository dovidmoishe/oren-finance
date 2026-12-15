import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { ActivityIndicator, Pressable, View, type LayoutChangeEvent } from 'react-native'
import { KeyboardStickyView } from 'react-native-keyboard-controller'
import { KeyboardAwareLegendList, useKeyboardChatComposerInset } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Fade } from '@/components/ui/fade'
import { GlassTarget, useGlassTarget } from 'oren-glass'
import { RotateCcw } from 'lucide-react-native'
import { Text } from '@/components/ui/text'
import { useColors } from '@/components/ui/use-colors'
import { groupTurns, startsAfterGap, type ChatTurn } from '@/lib/chat-turns'
import { useAgentStore } from '@/store/agent-store'
import { useModelPicker } from '@/store/agent-model-queries'
import { CHAT_HEADER_HEIGHT, ChatHeader } from './chat-header'
import { Composer } from './composer'
import { ChatEmptyState } from './empty-state'
import { TurnView } from './turn-view'
import { haptic } from '@/services/haptics'

/**
 * The chat surface. Messages are grouped into turns. The newest turn is at least one
 * screen tall, so when you ask something the list scrolls it up under the header and
 * Oren's answer fills in below it, with older turns above. The composer floats in a
 * KeyboardStickyView and reports its height so nothing hides under it. `onBack`: the chat was
 * pushed over another screen, so the header leads back to it instead of opening the menu.
 */
export function ChatView({ threadId, onBack }: { threadId?: string; onBack?: () => void }) {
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
  const send = useAgentStore((s) => s.sendFromChat)
  const stop = useAgentStore((s) => s.stop)
  const retry = useAgentStore((s) => s.retry)
  const openThread = useAgentStore((s) => s.openThread)
  const newChat = useAgentStore((s) => s.newChat)
  const modelPicker = useModelPicker()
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
      <ChatHeader target={glassTargetId} onNewChat={newChat} onBack={onBack} />
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} className="absolute inset-x-0 bottom-0">
        <View ref={composerRef} onLayout={handleComposerLayout}>
          <Composer
            target={glassTargetId}
            busy={isSending}
            picker={modelPicker}
            onSend={(text) => void send(text)}
            onStop={stop}
          />
        </View>
      </KeyboardStickyView>
    </View>
  )
}

function ErrorRow({ message, onRetry }: { message: string; onRetry: () => void }) {
  const colors = useColors()
  return (
    <View className="mx-5 mb-4 flex-row items-center gap-3 rounded-[18px] border border-border bg-panel-subtle px-4 py-3">
      <Text className="flex-1 text-[14px] text-foreground">{message}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        onPressIn={haptic.tap}
        hitSlop={8}
        className="flex-row items-center gap-1"
      >
        <RotateCcw size={14} color={colors.foreground} />
        <Text className="text-[14px] font-semibold text-foreground">Retry</Text>
      </Pressable>
    </View>
  )
}
