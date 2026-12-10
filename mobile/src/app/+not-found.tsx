import { Stack, useRouter } from 'expo-router'
import { Button } from '@/components/ui/button'
import { StatusScreen } from '@/components/ui/status-screen'

/** Any link or route the app doesn't have, such as an old deep link. */
export default function NotFoundScreen() {
  const router = useRouter()
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <StatusScreen
        painting="lake"
        says="I looked everywhere, but that page isn't here."
        title="Page not found"
        body="The link may be old or mistyped. Your chats and portfolio are where you left them."
        actions={<Button onPress={() => router.replace('/')}>Back to chat</Button>}
      />
    </>
  )
}
