import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'
describe('APP_CLUSTER', () => {
  afterEach(() => {
    jest.resetModules()
  })

  function clusterFor(demo: boolean) {
    jest.doMock('../config', () => ({ DEMO_MODE: demo, SOLANA_RPC_URL: 'https://rpc.oren.test' }))
    let cluster: { id: string; url: string } | undefined
    jest.isolateModules(() => {
      cluster = require('../solana-cluster').APP_CLUSTER
    })
    return cluster
  }

  it('signs live trades on mainnet with the configured RPC, never falling back to devnet', () => {
    expect(clusterFor(false)).toMatchObject({ id: 'solana:mainnet', url: 'https://rpc.oren.test' })
  })

  it('uses devnet only in demo mode', () => {
    expect(clusterFor(true)).toMatchObject({ id: 'solana:devnet' })
  })
})
