jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

import { ForbiddenException } from '@nestjs/common';
import { fakeSession, isPublicRoute } from '../auth/auth-session.testing';
import { PortfolioController } from './portfolio.controller';

describe('PortfolioController', () => {
  const wallet = '11111111111111111111111111111111';
  const portfolio = {
    getPortfolio: jest.fn().mockResolvedValue({ walletAddress: wallet }),
    getHistory: jest.fn().mockResolvedValue({ points: [] }),
    getActivity: jest.fn().mockResolvedValue({ items: [] }),
  };
  const calendar = {
    getCalendar: jest.fn().mockResolvedValue({ days: [] }),
    getDay: jest.fn().mockResolvedValue({ agentEvents: [] }),
  };
  const owner = fakeSession({ wallets: [wallet] });
  const stranger = fakeSession({ wallets: ['someone-else'] });
  let controller: PortfolioController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new PortfolioController(portfolio as never, calendar as never);
  });

  it('keeps on-chain balances public', async () => {
    await controller.getPortfolio(wallet);
    expect(isPublicRoute(controller, 'getPortfolio')).toBe(true);
    expect(portfolio.getPortfolio).toHaveBeenCalledWith(wallet);
  });

  it('passes the selected chart range to history after checking wallet ownership', async () => {
    await controller.getHistory(owner, wallet, { range: '1W' });
    expect(portfolio.getHistory).toHaveBeenCalledWith(wallet, '1W');
  });

  it.each([
    [
      'history',
      () => controller.getHistory(stranger, wallet, {}),
      portfolio.getHistory,
    ],
    [
      'activity',
      () => controller.getActivity(stranger, wallet),
      portfolio.getActivity,
    ],
    [
      'calendar',
      () => controller.getCalendar(stranger, wallet, {}),
      calendar.getCalendar,
    ],
    [
      'calendar day',
      () => controller.getCalendarDay(stranger, wallet, '2026-11-06', {}),
      calendar.getDay,
    ],
  ])('refuses %s to anyone but the wallet owner', (_name, call, service) => {
    expect(call).toThrow(ForbiddenException);
    expect(service).not.toHaveBeenCalled();
  });

  it('returns the calendar day, including agent events, to the owner', async () => {
    await expect(
      controller.getCalendarDay(owner, wallet, '2026-11-06', {}),
    ).resolves.toEqual({ agentEvents: [] });
  });
});
