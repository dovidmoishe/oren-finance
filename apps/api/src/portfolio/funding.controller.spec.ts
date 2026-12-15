import { ForbiddenException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { fakeSession } from '../auth/auth-session.testing';
import { FundingController } from './funding.controller';
import { FundingService } from './funding.service';
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('funding ownership boundary', () => {
  const snapshot = jest.fn();
  const observe = jest.fn();
  const controller = new FundingController({
    snapshot,
    observe,
  } as unknown as FundingService);
  const session = fakeSession({ wallets: ['owned'] });
  beforeEach(() => {
    snapshot.mockReset();
    observe.mockReset();
  });
  it('does not read balances for an unlinked wallet', () => {
    expect(() => controller.snapshot(session, 'unlinked')).toThrow(
      ForbiddenException,
    );
    expect(snapshot).not.toHaveBeenCalled();
  });
  it('returns a snapshot for the session wallet', async () => {
    snapshot.mockResolvedValue({ wallet: 'owned' });
    await expect(controller.snapshot(session, 'owned')).resolves.toEqual({
      wallet: 'owned',
    });
    expect(snapshot).toHaveBeenCalledWith('owned');
  });
  it('rejects a stream before sending headers or subscribing to balances', () => {
    const response = { status: jest.fn(), flushHeaders: jest.fn() };
    expect(() =>
      controller.stream(
        session,
        'unlinked',
        { headers: {} } as Request,
        response as unknown as Response,
      ),
    ).toThrow(ForbiddenException);
    expect(response.status).not.toHaveBeenCalled();
    expect(response.flushHeaders).not.toHaveBeenCalled();
    expect(observe).not.toHaveBeenCalled();
  });
});
