import { independentGrantActive } from './api-trade-request';

const now = Date.parse('2026-12-07T12:00:00Z');
const actor = {
  clientId: 'client',
  userId: 'user',
  walletId: 'wallet-id',
  wallet: 'wallet',
};
function input() {
  return {
    grant: {
      id: 'grant',
      ...actor,
      signerId: 'signer',
      policyId: 'policy',
      perTradeLimitUsd: '5.000000',
      dailyLimitUsd: '10.000000',
      maxSlippageBps: 50,
      allowSell: false,
      status: 'active' as 'pending' | 'active' | 'revoked',
      createdAt: new Date(now - 3_600_000),
      expiresAt: new Date(now + 3_600_000) as Date | null,
      activatedAt: new Date(now - 1_800_000) as Date | null,
    },
    connection: {
      grantId: 'connection',
      ...actor,
      scopes: 'oren.read oren.trade.execute',
      createdAt: new Date(now - 60_000),
      revokedAt: null as Date | null,
    },
    actor,
    intent: {
      side: 'buy' as 'buy' | 'sell',
      slippageBps: 50,
      expiresAt: new Date(now + 300_000),
    },
    expiry: now + 20_000,
    now,
  };
}

describe('independentGrantActive', () => {
  it('accepts an active grant with a fresh execute connection', () => {
    expect(independentGrantActive(input())).toBe(true);
  });

  it.each([
    [
      'revoked grant',
      (i: ReturnType<typeof input>) => (i.grant.status = 'revoked'),
    ],
    [
      'expired grant',
      (i: ReturnType<typeof input>) => (i.grant.expiresAt = new Date(now - 1)),
    ],
    [
      'revoked connection',
      (i: ReturnType<typeof input>) => (i.connection.revokedAt = new Date(now)),
    ],
    [
      'connection older than activation',
      (i: ReturnType<typeof input>) =>
        (i.connection.createdAt = new Date(now - 2_000_000)),
    ],
    [
      'sell without permission',
      (i: ReturnType<typeof input>) => (i.intent.side = 'sell'),
    ],
    [
      'slippage over the grant',
      (i: ReturnType<typeof input>) => (i.intent.slippageBps = 51),
    ],
    [
      'missing execute scope',
      (i: ReturnType<typeof input>) => (i.connection.scopes = 'oren.read'),
    ],
    ['expired request', (i: ReturnType<typeof input>) => (i.expiry = now)],
    [
      'another wallet',
      (i: ReturnType<typeof input>) => (i.grant.wallet = 'other'),
    ],
  ])('rejects a %s', (_name, change) => {
    const value = input();
    change(value);
    expect(independentGrantActive(value)).toBe(false);
  });
});
