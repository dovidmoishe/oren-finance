jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
import { ForbiddenException } from '@nestjs/common';
import { fakeSession } from '../auth/auth-session.testing';
import { VaultController } from './vault.controller';

describe('VaultController', () => {
  const stranger = fakeSession({ wallets: ['attacker'] });

  it('refuses every wallet route for callers who do not own the wallet', () => {
    const vault = {
      listVaults: jest.fn(),
      prepareLock: jest.fn(),
      prepareUnlock: jest.fn(),
      confirmLock: jest.fn(),
      confirmUnlock: jest.fn(),
    };
    const controller = new VaultController(vault as never);

    expect(() => controller.list(stranger, 'wallet')).toThrow(
      ForbiddenException,
    );
    expect(() =>
      controller.prepareLock(stranger, {
        action: 'lock',
        wallet: 'wallet',
        asset: 'NVDA',
        amount: 1,
        unlockAt: new Date(),
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.prepareUnlock(stranger, {
        action: 'unlock',
        wallet: 'wallet',
        lockAddress: 'lockbox',
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.confirmUnlock(stranger, {
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
      }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.confirmLock(stranger, {
        wallet: 'wallet',
        lockAddress: 'lockbox',
        signature: 'sig',
        mint: 'mint',
        amount: 1,
        unlockAt: new Date(),
      }),
    ).toThrow(ForbiddenException);
    for (const method of Object.values(vault))
      expect(method).not.toHaveBeenCalled();
  });
});
