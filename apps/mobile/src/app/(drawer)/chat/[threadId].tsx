import { useLocalSearchParams } from 'expo-router'
import { ChatView } from '@/components/chat/chat-view'

export default function ThreadScreen() {
  const { threadId } = useLocalSearchParams<{ threadId: string }>()
  return <ChatView threadId={threadId} />
}
