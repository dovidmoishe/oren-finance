import { useState } from 'react'

/** A pull's refresh: spins from the pull until the refetch settles, whether it worked or not. */
export function pullRefresh(refetch: () => Promise<unknown>, setRefreshing: (on: boolean) => void) {
  setRefreshing(true)
  return refetch()
    .catch(() => undefined) // the query keeps its own error to show; the spinner just stops
    .finally(() => setRefreshing(false))
}

/**
 * State for a RefreshControl that spins only while the user's own pull is loading. Driving it
 * from a query's `isRefetching` also spins for background refreshes, and on iOS a spinner
 * that starts without a pull pushes the whole screen down and leaves a gap.
 */
export function usePullRefresh(refetch: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false)
  return { refreshing, onRefresh: () => void pullRefresh(refetch, setRefreshing) }
}
