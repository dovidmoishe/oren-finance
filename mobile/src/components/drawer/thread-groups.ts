import type { AgentRecentThread } from '@/types'

export interface ThreadGroup {
  label: string
  threads: AgentRecentThread[]
}

const DAY = 24 * 60 * 60 * 1000

/**
 * Groups chats the way a chat sidebar reads: Today, Yesterday, Previous 7 days, Older.
 * Filters by title first when the user is searching. Empty groups are left out.
 */
export function groupThreads(threads: AgentRecentThread[], query = '', now = new Date()): ThreadGroup[] {
  const needle = query.trim().toLowerCase()
  const matching = needle ? threads.filter((t) => t.title.toLowerCase().includes(needle)) : threads
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const buckets: ThreadGroup[] = [
    { label: 'Today', threads: [] },
    { label: 'Yesterday', threads: [] },
    { label: 'Previous 7 days', threads: [] },
    { label: 'Older', threads: [] },
  ]
  for (const thread of [...matching].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))) {
    const at = Date.parse(thread.updatedAt)
    const index = at >= startOfToday ? 0 : at >= startOfToday - DAY ? 1 : at >= startOfToday - 7 * DAY ? 2 : 3
    buckets[index].threads.push(thread)
  }
  return buckets.filter((group) => group.threads.length > 0)
}
