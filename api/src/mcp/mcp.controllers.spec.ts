import {
  type INestApplication,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import request from 'supertest';
import { GrowthRecorder } from '../admin/reporting/growth-recorder.service';
import { AgentService } from '../agent/agent.service';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { SessionGuard } from '../auth/session.guard';
import { configureHttp } from '../common/http/configure-http';
import { PreviewGuard } from '../common/preview.guard';
import { AgentUsageLimit } from '../common/rate-limit';
import { APP_ENV } from '../config/constants';
import { ApiTradeAuthorization } from '../mcp-auth/api-trade-authorization';
import { McpDelegationController } from './delegation/mcp-delegation.controller';
import { McpDelegationService } from './delegation/mcp-delegation.service';
import { McpIntentController } from './intents/mcp-intent.controller';
import { McpIntentService } from './intents/mcp-intent.service';
import { McpOAuthEnabledGuard } from './mcp-oauth-enabled.guard';
import { MCP_OAUTH_RUNTIME } from './mcp-oauth.provider';
import { McpSettings } from './mcp-settings';
import { DELEGATED_TRADE_GATE, GRANT_GATE } from './mcp-trading.providers';
import { McpModule } from './mcp.module';
import { OAuthConnectionsController } from './oauth/oauth-connections.controller';
import { OAuthConnectionsService } from './oauth/oauth-connections.service';
import { OAuthInteractionController } from './oauth/oauth-interaction.controller';
import { OAuthInteractionService } from './oauth/oauth-interaction.service';
import { McpConnectionRepository } from './repositories/mcp-connection.repository';
import { McpGrantRepository } from './repositories/mcp-grant.repository';
import { McpIntentRepository } from './repositories/mcp-intent.repository';
import { MCP_RESOURCE_DEPS } from './resource/mcp-resource-deps.provider';
import { McpResourceController } from './resource/mcp-resource.controller';
import { McpResourceService } from './resource/mcp-resource.service';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const APP_ORIGIN = 'https://oren.finance';
const INTENT_ID = '0b9f5c1e-6d2a-4c3b-9e8f-1a2b3c4d5e6f';
const owner = { userId: 'user-1', walletId: 'wallet-1', wallet: 'Wallet111' };

const unauthorized = () => Promise.reject(new UnauthorizedException());

function fakes() {
  const oauth = {
    issuer: 'https://api.oren.finance/oauth',
    appOrigin: APP_ORIGIN,
    resource: 'https://api.oren.finance/mcp',
    provider: {
      AccessToken: { find: jest.fn().mockResolvedValue(undefined) },
      Client: { find: jest.fn().mockResolvedValue(undefined) },
      callback: () => (_req: Request, res: Response) =>
        res.status(200).json({ provider: true }),
    },
  };
  const identity = {
    authenticate: jest.fn(unauthorized),
    verifyToken: jest.fn(unauthorized),
    requireMcpIdentity: jest.fn((authorization?: string) =>
      authorization === 'Bearer good' ? Promise.resolve(owner) : unauthorized(),
    ),
    requireMcpUser: jest.fn((authorization?: string) =>
      authorization === 'Bearer good'
        ? Promise.resolve(owner.userId)
        : unauthorized(),
    ),
    verifyMcpWallet: jest.fn().mockResolvedValue(undefined),
  };
  const connections = {
    findForToken: jest.fn().mockResolvedValue(undefined),
    isActive: jest.fn().mockResolvedValue(true),
    listActiveForUser: jest.fn().mockResolvedValue([
      {
        grantId: 'grant-1',
        clientId: 'client-1',
        wallet: owner.wallet,
        scopes: 'oren.read',
        createdAt: new Date('2026-12-01T00:00:00Z'),
      },
    ]),
    revoke: jest.fn().mockResolvedValue({ grantId: 'grant-1' }),
  };
  const intents = {
    findBrowserIntent: jest.fn().mockResolvedValue({
      id: INTENT_ID,
      grantId: 'grant-1',
      clientId: 'client-1',
      assetId: 'nvda',
      ticker: 'NVDA',
      amountUsd: '25.000000',
      amountShares: null,
      side: 'buy',
      stockMint: 'Mint111',
      slippageBps: 50,
      wallet: owner.wallet,
      expiresAt: new Date('2026-12-07T12:05:00Z'),
    }),
  };
  const grants = { findLiveDelegation: jest.fn().mockResolvedValue(undefined) };
  const authorization = {
    ownerChallenge: jest.fn().mockResolvedValue({ message: 'sign me' }),
  };
  return { oauth, identity, connections, intents, grants, authorization };
}

async function boot(options: { oauthEnabled?: boolean } = {}) {
  const fake = fakes();
  const oauthEnabled = options.oauthEnabled ?? true;
  const env = {
    CORS_ORIGIN: '*',
    MCP_OAUTH_ENABLED: oauthEnabled ? 'true' : undefined,
    MCP_DELEGATED_TRADES_ENABLED: false,
    MCP_DELEGATED_BUYS_ENABLED: false,
    MCP_DELEGATED_SELLS_ENABLED: false,
    MCP_DELEGATED_TRADES_PUBLIC: false,
    MCP_DELEGATED_TRADES_ALLOWED_USERS: [],
    DEPLOYMENT_ENV: 'development',
  };
  // McpModule's own middleware wiring, with the network and database edges faked.
  @Module({
    // Explicit, or the subclass would inherit McpModule's real imports.
    imports: [],
    controllers: [
      McpResourceController,
      McpDelegationController,
      McpIntentController,
      OAuthInteractionController,
      OAuthConnectionsController,
    ],
    providers: [
      { provide: APP_ENV, useValue: env },
      { provide: APP_GUARD, useClass: SessionGuard },
      { provide: APP_GUARD, useClass: PreviewGuard },
      {
        provide: MCP_OAUTH_RUNTIME,
        useValue: oauthEnabled ? fake.oauth : null,
      },
      { provide: PrivyWalletAuth, useValue: fake.identity },
      { provide: McpConnectionRepository, useValue: fake.connections },
      { provide: McpIntentRepository, useValue: fake.intents },
      { provide: McpGrantRepository, useValue: fake.grants },
      { provide: ApiTradeAuthorization, useValue: fake.authorization },
      { provide: GRANT_GATE, useValue: null },
      { provide: DELEGATED_TRADE_GATE, useValue: null },
      {
        provide: MCP_RESOURCE_DEPS,
        useValue: oauthEnabled
          ? {
              oauth: fake.oauth,
              connections: fake.connections,
              auth: fake.identity,
            }
          : null,
      },
      { provide: GrowthRecorder, useValue: { recordOauth: jest.fn() } },
      { provide: AgentService, useValue: {} },
      AgentUsageLimit,
      McpSettings,
      McpOAuthEnabledGuard,
      McpResourceService,
      McpDelegationService,
      McpIntentService,
      OAuthInteractionService,
      OAuthConnectionsService,
    ],
  })
  class TestMcpModule extends McpModule {}

  const module = await Test.createTestingModule({
    imports: [TestMcpModule],
  }).compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureHttp(app, env);
  await app.init();
  return { app, fake, http: request(app.getHttpServer()) };
}

describe('MCP and OAuth routes', () => {
  let app: INestApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('serves protected resource metadata at the root, without a session', async () => {
    const booted = await boot();
    app = booted.app;
    await booted.http
      .get('/.well-known/oauth-protected-resource/mcp')
      .expect(200, {
        resource: 'https://api.oren.finance/mcp',
        authorization_servers: ['https://api.oren.finance/oauth'],
        scopes_supported: ['oren.read', 'oren.trade.prepare', 'oren.agent'],
      });
  });

  it('answers an MCP call without a token with 401 and the metadata pointer', async () => {
    const booted = await boot();
    app = booted.app;
    const response = await booted.http
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
      .expect(401);
    expect(response.headers['www-authenticate']).toBe(
      'Bearer resource_metadata="https://api.oren.finance/.well-known/oauth-protected-resource/mcp"',
    );
    expect(response.text).toBe('Unauthorized');
    await booted.http
      .post('/mcp')
      .set('origin', 'https://evil.test')
      .expect(403);
    await booted.http.get('/mcp').expect(405);
  });

  it('reads the grant status for the signed-in owner and refuses others', async () => {
    const booted = await boot();
    app = booted.app;
    const response = await booted.http
      .get('/mcp/delegation')
      .set('authorization', 'Bearer good')
      .set('origin', APP_ORIGIN)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['access-control-allow-origin']).toBe(APP_ORIGIN);
    expect(response.body).toEqual({
      enabled: false,
      canEnroll: false,
      untilRevoked: false,
      maxDurationHours: 0,
      sellAvailable: false,
    });
    await booted.http
      .get('/mcp/delegation')
      .set('authorization', 'Bearer bad')
      .expect(401, 'Unauthorized');
    await booted.http
      .get('/mcp/delegation')
      .set('origin', 'https://evil.test')
      .expect(403);
  });

  it('answers the app preflight for browser routes itself', async () => {
    const booted = await boot();
    app = booted.app;
    const response = await booted.http
      .options('/mcp/delegation/prepare')
      .set('origin', APP_ORIGIN)
      .set('access-control-request-method', 'POST')
      .expect(204);
    expect(response.headers['access-control-allow-headers']).toBe(
      'Authorization, Content-Type',
    );
    expect(response.headers['access-control-allow-methods']).toBe(
      'GET, POST, OPTIONS',
    );
  });

  it('issues an owner challenge only for a token and a valid body', async () => {
    const booted = await boot();
    app = booted.app;
    await booted.http
      .post('/mcp/delegation/authorization')
      .send({ action: 'revoke', delegationId: INTENT_ID })
      .expect(401);
    await booted.http
      .post('/mcp/delegation/authorization')
      .set('authorization', 'Bearer good')
      .send({ action: 'unknown' })
      .expect(400, 'Bad Request');
    await booted.http
      .post('/mcp/delegation/authorization')
      .set('authorization', 'Bearer good')
      .send({ action: 'revoke', delegationId: INTENT_ID })
      .expect(200, { message: 'sign me' });
    expect(booted.fake.authorization.ownerChallenge).toHaveBeenCalledWith(
      'good',
      'revoke',
      { action: 'revoke', delegationId: INTENT_ID },
    );
  });

  it('answers 503 for grant enrollment while delegated trades are off', async () => {
    const booted = await boot();
    app = booted.app;
    await booted.http
      .post('/mcp/delegation/prepare')
      .set('authorization', 'Bearer good')
      .send({})
      .expect(503);
  });

  it('shows the review page its intent and hides malformed ids', async () => {
    const booted = await boot();
    app = booted.app;
    const response = await booted.http
      .get(`/mcp/intents/${INTENT_ID}`)
      .set('authorization', 'Bearer good')
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({
      id: INTENT_ID,
      ticker: 'NVDA',
      amountUsd: 25,
      wallet: owner.wallet,
    });
    await booted.http.get('/mcp/intents/not-a-uuid').expect(404);
    await booted.http
      .get(`/mcp/intents/${INTENT_ID}`)
      .set('authorization', 'Bearer bad')
      .expect(401);
  });

  it('only lets the Oren app bind an approval', async () => {
    const booted = await boot();
    app = booted.app;
    await booted.http
      .post(`/mcp/intents/${INTENT_ID}/approval/approval-1`)
      .set('authorization', 'Bearer good')
      .expect(403);
    await booted.http
      .post(`/mcp/intents/${INTENT_ID}/approval/approval-1`)
      .set('origin', APP_ORIGIN)
      .set('authorization', 'Bearer bad')
      .expect(400);
  });

  it('lists and revokes OAuth connections for the signed-in user', async () => {
    const booted = await boot();
    app = booted.app;
    const list = await booted.http
      .get('/oauth/connections')
      .set('authorization', 'Bearer good')
      .expect(200);
    expect(list.body).toEqual([
      {
        grantId: 'grant-1',
        clientId: 'client-1',
        wallet: owner.wallet,
        scopes: 'oren.read',
        createdAt: '2026-12-01T00:00:00.000Z',
        tradeConsentExpiresAt: '2026-12-08T00:00:00.000Z',
        clientKind: null,
        nativeClient: false,
      },
    ]);
    await booted.http.get('/oauth/connections').expect(401);
    await booted.http
      .post('/oauth/connections/grant-1/revoke')
      .set('authorization', 'Bearer good')
      .expect(403);
  });

  it('hands every other /oauth path to the OAuth provider', async () => {
    const booted = await boot();
    app = booted.app;
    await booted.http.get('/oauth/jwks').expect(200, { provider: true });
    await booted.http
      .get('/.well-known/oauth-authorization-server/oauth')
      .expect(200, { provider: true });
  });

  it('answers like an unknown route while MCP OAuth is off', async () => {
    const booted = await boot({ oauthEnabled: false });
    app = booted.app;
    const response = await booted.http.post('/mcp').expect(404);
    expect(response.body).toMatchObject({ message: 'Cannot POST /mcp' });
    await booted.http.get('/oauth/connections').expect(404);
  });
});
