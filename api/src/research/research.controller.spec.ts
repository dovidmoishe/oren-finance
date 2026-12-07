import { ForbiddenException } from '@nestjs/common';
import { fakeSession } from '../auth/auth-session.testing';
import { ResearchController } from './research.controller';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('ResearchController', () => {
  const research = {
    getStock: jest.fn(),
    save: jest.fn(),
    listSaved: jest.fn(),
    recordSourceOpen: jest.fn(),
  };
  const session = fakeSession({ userId: 'did:privy:user', wallets: ['owned'] });
  const controller = new ResearchController(research as never);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects an unlinked wallet before reading or saving research', async () => {
    expect(() => controller.getStock(session, 'nvda', 'other')).toThrow(
      ForbiddenException,
    );
    await expect(
      controller.save(session, 'nvda', 'other', { note: 'My thesis' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(research.getStock).not.toHaveBeenCalled();
    expect(research.save).not.toHaveBeenCalled();
  });

  it('saves a user note against a fresh server-generated snapshot', async () => {
    research.getStock.mockResolvedValue({ assetId: 'nvda' });
    research.save.mockResolvedValue({
      assetId: 'nvda',
      note: 'Demand is growing',
    });
    await expect(
      controller.save(session, 'nvda', 'owned', {
        note: '  Demand is growing  ',
      }),
    ).resolves.toMatchObject({ note: 'Demand is growing' });
    expect(research.getStock).toHaveBeenCalledWith('nvda', {
      userId: 'did:privy:user',
      walletAddress: 'owned',
      email: undefined,
    });
    expect(research.save).toHaveBeenCalledWith(
      { assetId: 'nvda' },
      'did:privy:user',
      'Demand is growing',
    );
  });
});
