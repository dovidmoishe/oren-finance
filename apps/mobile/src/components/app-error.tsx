import { useEffect } from 'react'
import type { ErrorBoundaryProps } from 'expo-router'
import { useRouter } from 'expo-router'
import { Button } from '@/components/ui/button'
import { StatusScreen } from '@/components/ui/status-screen'
import { haptic } from '@/services/haptics'

/**
 * Shown in place of any screen that throws while rendering. Try again re-renders it;
 * Back to chat leaves for the home screen. The message is kept small for support.
 */
export function AppError({ error, retry }: ErrorBoundaryProps) {
  const router = useRouter()
  useEffect(() => {
    haptic.error()
    console.error('Screen crashed', error)
  }, [error])
  return (
    <StatusScreen
      painting="garden"
      says="Something broke on my side while loading that screen."
      title="Something went wrong"
      body="Trying again usually fixes it. If you were placing a trade, check Portfolio before trying it again."
      detail={error.message}
      actions={
        <>
          <Button onPress={() => void retry()}>Try again</Button>
          <Button variant="secondary" onPress={() => router.replace('/')}>
            Back to chat
          </Button>
        </>
      }
    />
  )
}
