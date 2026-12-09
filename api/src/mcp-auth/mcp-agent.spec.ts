import { HttpException } from '@nestjs/common';
import express from 'express';
import request from 'supertest';
import type { AgentStreamEvent } from '../../types/agent';
import { AgentUsageLimit } from '../common/rate-limit';
import { handleMcpAgentRequest, type McpAgentDeps } from './mcp-agent';

const connection = {
  userId: 'did:privy:user',
  wallet: 'wallet-1',
  clientId: 'terminal-client',
  tokenScopes: new Set(['oren.read', 'oren.trade.prepare', 'oren.agent']),
};

function server(overrides: Partial<McpAgentDeps> = {}) {
  const event: AgentStreamEvent = {
    type: 'assistant_delta',
    turnId: 't',
    sequence: 0,
    timestamp: new Date(0),
    delta: 'hi',
  };
  const streamMessage = jest.fn(() =>
    (async function* () {
      yield await Promise.resolve(event);
    })(),
  );
  const deps: McpAgentDeps = {
    appOrigin: 'https://oren.finance',
    resourceMetadataUrl:
      'https://api.oren.finance/.well-known/oauth-protected-resource/mcp',
    access: jest.fn().mockResolvedValue(connection) as never,
    clientKind: jest.fn().mockResolvedValue('terminal'),
    agent: { streamMessage },
    usage: new AgentUsageLimit(),
    ...overrides,
  };
  const app = express();
  app.use(express.json());
  app.post('/mcp/agent', (req, res) => {
    void handleMcpAgentRequest(req, res, deps);
  });
  return { app, streamMessage };
}

describe('POST /mcp/agent', () => {
  it('streams the agent as the signed-in wallet on the terminal surface', async () => {
    const { app, streamMessage } = server();
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'How is NVDA doing?', threadId: 'thread-1' });

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    expect(response.text).toContain('"delta":"hi"');
    expect(streamMessage).toHaveBeenCalledWith(
      {
        walletAddress: 'wallet-1',
        message: 'How is NVDA doing?',
        threadId: 'thread-1',
      },
      expect.any(AbortSignal),
      { userId: 'did:privy:user', surface: 'terminal' },
    );
  });

  it('asks the client to sign in again without a valid MCP token', async () => {
    const { app, streamMessage } = server({
      access: jest.fn().mockResolvedValue(undefined) as never,
    });
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'hi' });

    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toContain(
      'resource_metadata=',
    );
    expect(streamMessage).not.toHaveBeenCalled();
  });

  it('refuses a sign-in without the agent permission', async () => {
    const { app, streamMessage } = server({
      access: jest.fn().mockResolvedValue({
        ...connection,
        tokenScopes: new Set(['oren.read', 'oren.trade.prepare']),
      }) as never,
    });
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'hi' });
    expect(response.status).toBe(403);
    expect(streamMessage).not.toHaveBeenCalled();
  });

  it('refuses apps other than the Oren Terminal', async () => {
    const { app, streamMessage } = server({
      clientKind: jest.fn().mockResolvedValue('codex'),
    });
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'hi' });
    expect(response.status).toBe(403);
    expect(streamMessage).not.toHaveBeenCalled();
  });

  it('rejects other web origins and malformed bodies', async () => {
    const { app } = server();
    expect(
      (
        await request(app)
          .post('/mcp/agent')
          .set('Origin', 'https://evil.example')
          .send({ message: 'hi' })
      ).status,
    ).toBe(403);
    expect(
      (await request(app).post('/mcp/agent').send({ message: '' })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/mcp/agent')
          .send({ message: 'x'.repeat(4_001) })
      ).status,
    ).toBe(400);
  });

  it('applies the daily agent limit per wallet', async () => {
    const usage = new AgentUsageLimit();
    jest.spyOn(usage, 'assertAllowed').mockImplementation(() => {
      throw new HttpException('Too many', 429);
    });
    const { app, streamMessage } = server({ usage });
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'hi' });
    expect(response.status).toBe(429);
    expect(streamMessage).not.toHaveBeenCalled();
  });

  it("chats on the user's saved model and spends its weight", async () => {
    const usage = new AgentUsageLimit();
    const models = {
      resolve: jest.fn().mockResolvedValue({ id: 'claude-sonnet', weight: 3 }),
    };
    const { app, streamMessage } = server({ usage, models });
    const response = await request(app)
      .post('/mcp/agent')
      .send({ message: 'hi' });

    expect(response.status).toBe(200);
    expect(models.resolve).toHaveBeenCalledWith('did:privy:user');
    expect(usage.status('wallet-1').used).toBe(3);
    expect(streamMessage).toHaveBeenCalledWith(
      { walletAddress: 'wallet-1', message: 'hi', model: 'claude-sonnet' },
      expect.any(AbortSignal),
      { userId: 'did:privy:user', surface: 'terminal' },
    );
  });
});
