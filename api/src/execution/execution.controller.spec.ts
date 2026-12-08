jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));
import { ForbiddenException } from '@nestjs/common';
import { fakeSession, isPublicRoute } from '../auth/auth-session.testing';
import { ExecutionController } from './execution.controller';

describe('ExecutionController', () => {
  const wallet = '11111111111111111111111111111111';
  const other = '22222222222222222222222222222222';
  const execution = {
    getQuote: jest.fn(),
    prepare: jest.fn(),
    confirm: jest.fn(),
    confirmLimitOrder: jest.fn(),
    confirmCancelLimitOrder: jest.fn(),
    createBasket: jest.fn(),
    prepareBasketPurchase: jest.fn(),
    getExecutionStatus: jest.fn(),
    listLimitOrders: jest.fn(),
  };
  const owner = fakeSession({ wallets: [wallet] });
  const stranger = fakeSession({ wallets: [other] });
  let controller: ExecutionController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ExecutionController(execution as never);
  });

  it('delegates basket creation to ExecutionService', async () => {
    execution.createBasket.mockResolvedValue({ id: 'basket-1' });

    await expect(
      controller.basket({
        amountUsd: 100,
        prompt: 'Build a basket',
      }),
    ).resolves.toEqual({ id: 'basket-1' });

    expect(execution.createBasket).toHaveBeenCalledWith({
      amountUsd: 100,
      prompt: 'Build a basket',
      candidates: undefined,
    });
  });

  it('keeps only quotes and unsigned proposals public', () => {
    const isPublic = (name: keyof ExecutionController) =>
      isPublicRoute(controller, name);
    expect(isPublic('quote')).toBe(true);
    expect(isPublic('basket')).toBe(true);
    expect(isPublic('proposeLimitOrder')).toBe(true);
    expect(isPublic('prepareBasket')).toBe(false);
    expect(isPublic('status')).toBe(false);
    expect(isPublic('listLimitOrders')).toBe(false);
  });

  it('prepares a basket only for the session wallet', async () => {
    execution.prepareBasketPurchase.mockResolvedValue({
      basketId: 'basket-1',
      transactions: [],
    });

    await expect(
      controller.prepareBasket(owner, { basketId: 'basket-1', wallet }),
    ).resolves.toEqual({ basketId: 'basket-1', transactions: [] });
    expect(execution.prepareBasketPurchase).toHaveBeenCalledWith({
      basketId: 'basket-1',
      wallet,
    });

    execution.prepareBasketPurchase.mockClear();
    expect(() =>
      controller.prepareBasket(stranger, { basketId: 'basket-1', wallet }),
    ).toThrow(ForbiddenException);
    expect(execution.prepareBasketPurchase).not.toHaveBeenCalled();
  });

  it('lists limit orders only for the session wallet', async () => {
    execution.listLimitOrders.mockResolvedValue([]);
    await controller.listLimitOrders(owner, wallet, 'true');
    expect(execution.listLimitOrders).toHaveBeenCalledWith(wallet, {
      includeHistory: true,
    });
    execution.listLimitOrders.mockClear();
    expect(() => controller.listLimitOrders(stranger, wallet)).toThrow(
      ForbiddenException,
    );
    expect(execution.listLimitOrders).not.toHaveBeenCalled();
  });

  it('reads execution status through the session ownership check', async () => {
    execution.getExecutionStatus.mockResolvedValue({ status: 'confirmed' });
    await controller.status(owner, 'exec-1');
    const [id, ownsWallet] = execution.getExecutionStatus.mock.calls[0] as [
      string,
      (wallet: string) => boolean,
    ];
    expect(id).toBe('exec-1');
    expect(ownsWallet(wallet)).toBe(true);
    expect(ownsWallet(other)).toBe(false);
  });

  it('records the session account on prepared and confirmed trades', async () => {
    await controller.prepare(owner, { quoteId: 'q', wallet });
    expect(execution.prepare).toHaveBeenCalledWith(
      { quoteId: 'q', wallet },
      'direct',
      owner.userId,
    );
    await controller.confirm(owner, { quoteId: 'q', wallet, signature: 's' });
    expect(execution.confirm).toHaveBeenCalledWith(
      { quoteId: 'q', wallet, signature: 's' },
      owner.userId,
    );
  });

  describe('signature-reporting routes require the wallet owner', () => {
    it.each([
      ['prepare', () => controller.prepare(stranger, { quoteId: 'q', wallet })],
      [
        'confirm',
        () =>
          controller.confirm(stranger, {
            quoteId: 'q',
            wallet,
            signature: 's',
          }),
      ],
      [
        'confirmLimitOrder',
        () =>
          controller.confirmLimitOrder(stranger, {
            proposalId: 'p',
            wallet,
            signature: 's',
          }),
      ],
      [
        'confirmCancelLimitOrder',
        () =>
          controller.confirmCancelLimitOrder(stranger, {
            orderKey: 'o',
            wallet,
            signature: 's',
          }),
      ],
    ] as const)(
      '%s rejects callers who do not own the wallet',
      (method, call) => {
        expect(call).toThrow(
          new ForbiddenException('Wallet is not linked to this account'),
        );
        expect(execution[method]).not.toHaveBeenCalled();
      },
    );

    it('lets the owner confirm', async () => {
      execution.confirm.mockResolvedValue({ status: 'submitted' });
      await controller.confirm(owner, { quoteId: 'q', wallet, signature: 's' });
      expect(execution.confirm).toHaveBeenCalled();
    });
  });
});
