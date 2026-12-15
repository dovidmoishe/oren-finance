import { describe, expect, it } from '@jest/globals'
import { detachedSignature, isWalletCancellation } from '../wallet-service'

const message = new TextEncoder().encode('oren.finance wants you to sign in with your Solana account')
const signature = Uint8Array.from({ length: 64 }, (_, index) => index + 1)

describe('detachedSignature', () => {
  it('keeps a bare 64-byte signature', () => {
    expect(detachedSignature(message, signature)).toEqual(signature)
  })

  it('takes the signature off a payload that carries the message first', () => {
    const payload = new Uint8Array([...message, ...signature])
    expect(detachedSignature(message, payload)).toEqual(signature)
  })

  it('refuses a payload it cannot match to the message', () => {
    const other = new TextEncoder().encode('a different message of the very same length, padded out to match!!')
    const payload = new Uint8Array([...other.slice(0, message.length), ...signature])
    expect(() => detachedSignature(message, payload)).toThrow('cannot read')
    expect(() => detachedSignature(message, signature.slice(0, 32))).toThrow('cannot read')
  })
})

describe('isWalletCancellation', () => {
  it('treats a Seeker Connect cancel or decline as the user backing out, not a failure', () => {
    const seekerError = (code: string) => Object.assign(new Error('wallet'), { name: 'SeekerConnectError', code })
    expect(isWalletCancellation(seekerError('cancelled'))).toBe(true)
    expect(isWalletCancellation(seekerError('authorization-declined'))).toBe(true)
    expect(isWalletCancellation(seekerError('request-declined'))).toBe(true)
    expect(isWalletCancellation(seekerError('association-failed'))).toBe(false)
  })
})
