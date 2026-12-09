import {
  BadRequestException,
  ForbiddenException,
  HttpException,
} from '@nestjs/common';
import { AgentUsageLimit } from '../common/rate-limit';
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

  describe('with the model catalog', () => {
    const reply = {
      threadId: 'thread-1',
      message: { id: 'msg-1', role: 'assistant', content: 'Done' },
    };

    it('resolves the model, spends its weight and passes the catalog id on', async () => {
      const agent = { message: jest.fn().mockResolvedValue(reply) };
      const usage = new AgentUsageLimit();
      const models = {
        resolve: jest.fn().mockResolvedValue({ id: 'claude-opus', weight: 6 }),
      };
      const controller = new AgentController(
        agent as never,
        usage,
        models as never,
      );

      await controller.message(session, {
        walletAddress: 'wallet-1',
        message: 'Hi',
        model: 'claude-opus',
      });

      expect(models.resolve).toHaveBeenCalledWith(
        'did:privy:user',
        'claude-opus',
      );
      expect(usage.status('wallet-1')).toMatchObject({ used: 6 });
      expect(agent.message).toHaveBeenCalledWith(
        { walletAddress: 'wallet-1', message: 'Hi', model: 'claude-opus' },
        expect.objectContaining({ userId: 'did:privy:user' }),
      );
    });

    it('refuses an unknown model with a 400 and spends nothing', async () => {
      const agent = { message: jest.fn() };
      const usage = new AgentUsageLimit();
      const models = {
        resolve: jest
          .fn()
          .mockRejectedValue(new BadRequestException('model must be one of')),
      };
      const controller = new AgentController(
        agent as never,
        usage,
        models as never,
      );

      await expect(
        controller.message(session, {
          walletAddress: 'wallet-1',
          message: 'Hi',
          model: 'gpt-4o',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(usage.status('wallet-1').used).toBe(0);
      expect(agent.message).not.toHaveBeenCalled();
    });

    it('refuses a model whose weight no longer fits the allowance', async () => {
      const agent = { message: jest.fn().mockResolvedValue(reply) };
      const usage = new AgentUsageLimit();
      for (let i = 0; i < 33; i++)
        usage.assertAllowed('wallet-1', undefined, 6);
      const models = {
        resolve: jest.fn().mockResolvedValue({ id: 'claude-opus', weight: 6 }),
      };
      const controller = new AgentController(
        agent as never,
        usage,
        models as never,
      );
      await expect(
        controller.message(session, {
          walletAddress: 'wallet-1',
          message: 'Hi',
        }),
      ).rejects.toBeInstanceOf(HttpException);
      expect(agent.message).not.toHaveBeenCalled();
    });
  });
});
