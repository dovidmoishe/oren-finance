import { focusManager, QueryClient } from '@tanstack/react-query'
import { AppState, Platform } from 'react-native'
import { ApiError } from '@/services/api-client'

/**
 * Server state (stocks, charts, portfolio, alerts) lives in TanStack Query. Zustand
 * stores keep only client state: the chat stream, trades being signed, wallet, theme.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      // A 4xx will not change on retry; network and 5xx errors get two more tries.
      retry: (failures, error) => !(error instanceof ApiError && error.status < 500) && failures < 2,
    },
    mutations: { retry: false },
  },
})

// React Native has no window focus: refetch stale queries when the app comes back to the foreground.
AppState.addEventListener('change', (status) => {
  if (Platform.OS !== 'web') focusManager.setFocused(status === 'active')
})
