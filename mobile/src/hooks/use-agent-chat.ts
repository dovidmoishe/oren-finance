import { useRouter } from 'expo-router'
import { useAgentStore } from '@/store/agent-store'
import { useComposerDraft } from '@/store/composer-draft-store'
import type { AgentTag } from '@/types'

/** Opens a new Oren chat with one agent already tagged in the composer ("Ask {name}"). */
export function useAskAgent() {
  const router = useRouter()
  const newChat = useAgentStore((s) => s.newChat)
  const startDraft = useComposerDraft((s) => s.start)
  return (agent: AgentTag) => {
    newChat()
    startDraft('', agent)
    router.navigate('/')
  }
}

/** Opens a new Oren chat and sends the description of an agent for Oren to build. */
export function useDescribeAgent() {
  const router = useRouter()
  const newChat = useAgentStore((s) => s.newChat)
  const send = useAgentStore((s) => s.send)
  return (description: string) => {
    const text = description.trim()
    if (!text) return
    newChat()
    void send(`Build me an agent: ${text}`)
    router.navigate('/')
  }
}
