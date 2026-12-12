import { AppState, type AppStateStatus } from 'react-native'

type AppStateSource = Pick<typeof AppState, 'currentState' | 'addEventListener'>

/**
 * Resolves once the app is in the foreground, plus a short settle delay.
 *
 * React Native pauses JS timers while the app is in the background, and `fetch` resolves
 * through a timer, so network calls made while a wallet app is on screen never finish.
 * Call this after a wallet session closes and before the next network call or wallet session.
 */
export function waitForForeground(settleMs = 300, source: AppStateSource = AppState): Promise<void> {
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, settleMs))
  if (source.currentState === 'active') return settle()
  return new Promise<void>((resolve) => {
    const subscription = source.addEventListener('change', (state: AppStateStatus) => {
      if (state !== 'active') return
      subscription.remove()
      resolve(settle())
    })
  })
}
