import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { fakeSession } from '../auth/auth-session.testing';
import { AgentController } from './agent.controller';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('AgentController', () => {
  const session = fakeSession({
    userId: 'did:privy:user',
    wallets: ['wallet-1'],
    email: 'user@example.test',
  });

  it('returns thread, message, artifacts, and events', async () => {
    const agent = {
      message: jest.fn().mockResolvedValue({
        threadId: 'thread-1',
        message: {
          id: 'msg-1',
          threadId: 'thread-1',
          role: 'assistant',
          content: 'Done',
          createdAt: new Date('2026-09-13T10:00:00Z'),
        },
        artifacts: [],
        events: [{ type: 'assistant_completed', timestamp: new Date() }],
      }),
    };
    const controller = new AgentController(agent as never);

    await expect(
      controller.message(session, { walletAddress: 'wallet-1', message: 'Hi' }),
    ).resolves.toMatchObject({
      threadId: 'thread-1',
      message: { content: 'Done' },
      artifacts: [],
      events: [{ type: 'assistant_completed' }],
    });
    // The verified session identity is handed on, so the service never re-checks it.
    expect(agent.message).toHaveBeenCalledWith(
      { walletAddress: 'wallet-1', message: 'Hi' },
      { userId: 'did:privy:user', email: 'user@example.test', surface: 'app' },
    );
  });

  it('rejects a missing message through the service contract', async () => {
    const agent = {
      message: jest.fn().mockRejectedValue(new BadRequestException()),
    };
    const controller = new AgentController(agent as never);

    await expect(
      controller.message(session, { walletAddress: 'wallet-1', message: '' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('denies another wallet before chatting or reading private history', () => {
    const agent = { message: jest.fn(), getThreadMessages: jest.fn() };
    const controller = new AgentController(agent as never);
    expect(() =>
      controller.message(session, { walletAddress: 'other', message: 'Hi' }),
    ).toThrow(ForbiddenException);
    expect(() =>
      controller.getThreadMessages(session, 'thread-1', {
        walletAddress: 'other',
      }),
    ).toThrow(ForbiddenException);
    expect(agent.message).not.toHaveBeenCalled();
    expect(agent.getThreadMessages).not.toHaveBeenCalled();
  });
});
