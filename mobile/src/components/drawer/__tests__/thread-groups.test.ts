import { describe, expect, it } from '@jest/globals'
import { groupThreads } from '../thread-groups'

const now = new Date(2026, 11, 10, 14, 0)
const at = (daysAgo: number, hour = 9) => new Date(2026, 11, 10 - daysAgo, hour).toISOString()
const threads = [
  { id: 'a', title: 'How is NVDA doing?', updatedAt: at(0) },
  { id: 'b', title: 'Buy apple', updatedAt: at(1) },
  { id: 'c', title: 'What moved this week', updatedAt: at(4) },
  { id: 'd', title: 'Tesla earnings', updatedAt: at(30) },
]

describe('groupThreads', () => {
  it('buckets chats by day, newest first', () => {
    expect(groupThreads(threads, '', now).map((g) => [g.label, g.threads.map((t) => t.id)])).toEqual([
      ['Today', ['a']],
      ['Yesterday', ['b']],
      ['Previous 7 days', ['c']],
      ['Older', ['d']],
    ])
  })

  it('filters by title and drops empty groups', () => {
    expect(groupThreads(threads, 'nvda', now)).toEqual([{ label: 'Today', threads: [threads[0]] }])
    expect(groupThreads(threads, 'zzz', now)).toEqual([])
  })
})
