import { describe, expect, it, jest } from '@jest/globals'
import { pullRefresh } from '../use-pull-refresh'

describe('pullRefresh', () => {
  it('spins from the pull until the refetch is done', async () => {
    const states: boolean[] = []
    await pullRefresh(
      () => Promise.resolve('fresh'),
      (on) => states.push(on),
    )
    expect(states).toEqual([true, false])
  })

  it('stops spinning when the refetch fails', async () => {
    const setRefreshing = jest.fn()
    await pullRefresh(() => Promise.reject(new Error('offline')), setRefreshing)
    expect(setRefreshing.mock.calls).toEqual([[true], [false]])
  })
})
