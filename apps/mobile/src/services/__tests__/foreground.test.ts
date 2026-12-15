import { describe, expect, it, jest } from '@jest/globals'
import type { AppStateStatus } from 'react-native'
import { waitForForeground } from '../foreground'

function fakeAppState(initial: AppStateStatus) {
  let listener: ((state: AppStateStatus) => void) | undefined
  const remove = jest.fn()
  const source = {
    currentState: initial,
    addEventListener: jest.fn((_type: string, next: (state: AppStateStatus) => void) => {
      listener = next
      return { remove }
    }),
  }
  return { source: source as never, emit: (state: AppStateStatus) => listener?.(state), remove }
}

describe('waitForForeground', () => {
  it('resolves right away when the app is already active', async () => {
    const { source } = fakeAppState('active')
    await expect(waitForForeground(0, source)).resolves.toBeUndefined()
  })

  it('waits while a wallet app is in front and resolves once the app is active again', async () => {
    const { source, emit, remove } = fakeAppState('background')
    let done = false
    const waiting = waitForForeground(0, source).then(() => {
      done = true
    })

    emit('inactive')
    await Promise.resolve()
    expect(done).toBe(false)

    emit('active')
    await waiting
    expect(done).toBe(true)
    expect(remove).toHaveBeenCalledTimes(1)
  })
})
