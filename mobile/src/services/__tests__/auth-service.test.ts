import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import type { AuthAccount } from '@/types'

jest.mock('@/services/storage', () => ({ readJson: jest.fn(), writeJson: jest.fn() }))
jest.mock('@/services/wallet-service', () => ({
  isWalletCancellation: () => false,
  signInWithWalletMessage: jest.fn(),
}))

// eslint-disable-next-line import/first -- the mocks above must register before the service loads
import { sendEmailCode, signInWithProvider } from '../auth-service'
// eslint-disable-next-line import/first
import { registerPrivyAdapter, type PrivyAdapter } from '../privy-service'

const account: AuthAccount = { userId: 'did:privy:1' } as AuthAccount

/** A Privy stand-in that, like the SDK, refuses to log in while it holds a session. */
function fakePrivy(session: AuthAccount | undefined) {
  let user = session
  const loggedIn = () => {
    if (user) throw new Error('Already logged in, use `useLinkWithEmail` if you are trying to link an email')
  }
  const adapter = {
    isReady: () => true,
    currentAccount: () => user,
    sendEmailCode: jest.fn(async () => loggedIn()),
    loginWithOAuth: jest.fn(async () => {
      loggedIn()
      return account
    }),
    logout: jest.fn(async () => {
      user = undefined
    }),
  } as unknown as PrivyAdapter
  registerPrivyAdapter(adapter)
  return adapter
}

describe('a fresh sign-in over a session Privy restored late', () => {
  beforeEach(() => registerPrivyAdapter(undefined))

  it('ends the old session before sending an email code', async () => {
    const privy = fakePrivy(account)
    await expect(sendEmailCode(' Someone@Example.com ')).resolves.toBeUndefined()
    expect(privy.logout).toHaveBeenCalledTimes(1)
    expect(privy.sendEmailCode).toHaveBeenCalledWith('someone@example.com')
  })

  it('ends the old session before Google sign-in', async () => {
    const privy = fakePrivy(account)
    await expect(signInWithProvider('google')).resolves.toBe(account)
    expect(privy.logout).toHaveBeenCalledTimes(1)
  })

  it('does not log out when there is no session', async () => {
    const privy = fakePrivy(undefined)
    await sendEmailCode('someone@example.com')
    expect(privy.logout).not.toHaveBeenCalled()
  })
})
