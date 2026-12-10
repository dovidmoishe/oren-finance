import { useRouter } from 'expo-router'
import { useAgentStore } from '@/store/agent-store'

/** Opens a fresh chat and sends `prompt`, as the stock page's "Ask Oren" does. */
export function useAskOren() {
  const router = useRouter()
  const newChat = useAgentStore((s) => s.newChat)
  const send = useAgentStore((s) => s.send)
  return (prompt: string) => {
    newChat()
    router.navigate('/')
    void send(prompt)
  }
}
