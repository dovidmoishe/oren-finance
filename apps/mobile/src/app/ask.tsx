import { useEffect } from 'react'
import { useRouter } from 'expo-router'
import { ChatView } from '@/components/chat/chat-view'
import { useAgentStore } from '@/store/agent-store'
import { useComposerDraft } from '@/store/composer-draft-store'

/**
 * A chat opened from a screen deeper in the app ("Ask Uptrend Dip Buyer", "Ask Oren" on a stock).
 * It sits on top of that screen, so Back returns there rather than to the drawer's last page.
 */
export default function AskScreen() {
  const router = useRouter()

  // The home chat underneath shares the composer's tag. Leaving without asking anything drops it,
  // so home doesn't open still addressed to the agent; a conversation started here keeps it.
  useEffect(
    () => () => {
      if (useAgentStore.getState().messages.length === 0) useComposerDraft.getState().tag(null)
    },
    [],
  )

  return <ChatView onBack={router.back} />
}
