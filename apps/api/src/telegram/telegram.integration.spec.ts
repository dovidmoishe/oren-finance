import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import {
  BadRequestException,
  Global,
  type INestApplication,
  Module,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import request from 'supertest';
import type { AgentChatRequest } from '../../types/agent';
import type { GateReport } from '../../types/strategies';
import { AgentModule } from '../agent/agent.module';
import { AgentService, type VerifiedAgentCaller } from '../agent/agent.service';
import { AgentModelService } from '../agent/models/agent-models.service';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { AgentUsageLimit } from '../common/rate-limit';
import type { SessionRequest } from '../auth/current-session.decorator';
import { APP_ENV, DRIZZLE } from '../config/constants';
import * as schema from '../database/schema';
import { StrategiesModule } from '../strategies/strategies.module';
import { StrategySandbox } from '../strategies/sandbox';
import { StrategyRunStore } from '../strategies/strategy-runs.store';
import { StrategyVersionStore } from '../strategies/strategy-versions.store';
import { testStrategySecrets } from '../test/strategy-secrets';
import { TelegramClient } from './telegram.client';
import {
  TelegramChatBlockedError,
  TelegramRateLimitedError,
} from './telegram.errors';
import { TelegramChat } from './telegram-chat.service';
import { TelegramModule } from './telegram.module';
import { TelegramLinkRepository } from './telegram-link.repository';
import { hashLinkCode } from './telegram-link.service';
import { McpModule } from '../mcp/mcp.module';
import {
  McpConnectionRepository,
  TELEGRAM_CLIENT_ID,
} from '../mcp/repositories/mcp-connection.repository';
import type { McpDelegationRow } from '../mcp/repositories/mcp-grant.repository';
import { MCP_RESOURCE_DEPS } from '../mcp/resource/mcp-resource-deps.provider';

// The Privy SDK is ESM-only; the wallet lookup is faked where a test needs it.
jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

jest.setTimeout(30000);
const url = process.env.PAPER_TEST_DATABASE_URL;
const SECRET = 'webhook-secret-for-tests';
const TOKEN = '123456:telegram-token-for-tests';
const REFS = { QQQ: { assetId: 'invesco-qqq', mint: 'QQQx', decimals: 8 } };

(url ? describe : describe.skip)('Telegram on isolated PostgreSQL', () => {
  let admin: ReturnType<typeof postgres>;
  let client: ReturnType<typeof postgres>;
  let sandbox: StrategySandbox;
  let runs: StrategyRunStore;
  let versions: StrategyVersionStore;
  let links: TelegramLinkRepository;
  let telegram: TelegramClient;
  let app: INestApplication<Server>;
  /** Each sendMessage body Telegram would have received. */
  let sent: { chat_id: number; text: string }[];
  let chat: TelegramChat;
  /** What the Oren agent was asked, and the caller it ran as. */
  let asked: { body: AgentChatRequest; caller: VerifiedAgentCaller }[];
  let agentAnswer: (
    body: AgentChatRequest,
    caller: VerifiedAgentCaller,
  ) => Promise<{ threadId: string; message: { content: string } }>;
  let connections: McpConnectionRepository;
  /** The user's newest signing grant, as the MCP grant table would return it. */
  let grant: Partial<McpDelegationRow> | undefined;
  /** Telegram's HTTP answer, the only edge faked here. */
  let telegramAnswer: () => Response;
  const namespace = 'telegram_test_' + randomUUID().replaceAll('-', '');

  beforeAll(async () => {
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url!).hostname))
      throw new Error('Use a disposable local database');
    admin = postgres(url!, { onnotice: () => {} });
    await admin.unsafe('create schema ' + namespace);
    client = postgres(url!, {
      connection: { search_path: namespace },
      onnotice: () => {},
    });
    for (const file of [
      '0043_strategy_templates.sql',
      '0055_strategy_watch.sql',
      '0057_agent_names.sql',
      '0068_telegram_links.sql',
      '0069_telegram_chat_thread.sql',
      '0007_mcp_connections.sql',
      '0008_mcp_trade_intents.sql',
    ])
      await client.unsafe(
        readFileSync(
          resolve(__dirname, '../../lib/db/migrations', file),
          'utf8',
        ).replaceAll('--> statement-breakpoint', ''),
      );
    sandbox = await StrategySandbox.create();
    const db = drizzle(client, { schema });
    versions = new StrategyVersionStore(
      db,
      sandbox,
      await testStrategySecrets(db),
    );
    runs = new StrategyRunStore(db, versions);

    @Global()
    @Module({
      providers: [
        { provide: DRIZZLE, useValue: db },
        {
          provide: APP_ENV,
          useValue: {
            TELEGRAM_BOT_TOKEN: TOKEN,
            TELEGRAM_WEBHOOK_SECRET: SECRET,
            TELEGRAM_BOT_USERNAME: 'OrenTestBot',
            STRATEGY_USERS: ['alice', 'bob'],
            MCP_APP_ORIGIN: 'https://app.test',
          },
        },
      ],
      exports: [DRIZZLE, APP_ENV],
    })
    class FixtureModule {}
    // The real run store on the test schema, without the strategy workers.
    @Module({
      providers: [{ provide: StrategyRunStore, useValue: runs }],
      exports: [StrategyRunStore],
    })
    class RunStoreModule {}

    // The Oren agent and Privy are the edges here: the model and the wallet
    // lookup. The usage limit is the real one.
    @Module({
      providers: [
        {
          provide: AgentService,
          useValue: {
            message: (body: AgentChatRequest, caller: VerifiedAgentCaller) =>
              agentAnswer(body, caller),
          },
        },
        {
          provide: AgentModelService,
          useValue: {
            resolve: () => Promise.resolve({ id: 'test', weight: 1 }),
          },
        },
        AgentUsageLimit,
      ],
      exports: [AgentService, AgentModelService, AgentUsageLimit],
    })
    class AgentEdgeModule {}

    // MCP's quotes, intents and signer gate are its own specs' subject; here
    // only the grant lookup is faked. Connections are the real repository.
    @Module({
      providers: [
        McpConnectionRepository,
        {
          provide: MCP_RESOURCE_DEPS,
          useValue: {
            gate: {},
            delegatedSides: { buy: true, sell: true },
            grants: { latestDelegation: () => Promise.resolve(grant) },
          },
        },
      ],
      exports: [McpConnectionRepository, MCP_RESOURCE_DEPS],
    })
    class McpEdgeModule {}

    const module = await Test.createTestingModule({
      imports: [FixtureModule, TelegramModule],
    })
      .overrideModule(StrategiesModule)
      .useModule(RunStoreModule)
      .overrideModule(AgentModule)
      .useModule(AgentEdgeModule)
      .overrideModule(McpModule)
      .useModule(McpEdgeModule)
      .overrideProvider(PrivyWalletAuth)
      .useValue({
        requireEmbeddedWallet: (userId: string) =>
          Promise.resolve({
            userId,
            walletId: 'w',
            wallet: `wallet-${userId}`,
          }),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalGuards({
      canActivate(ctx) {
        const req = ctx.switchToHttp().getRequest<SessionRequest>();
        const user = req.headers.authorization?.replace('Bearer ', '');
        if (user) req.session = { userId: user, token: 'fixture' };
        return true;
      },
    });
    await app.init();
    links = module.get(TelegramLinkRepository);
    telegram = module.get(TelegramClient);
    chat = module.get(TelegramChat);
    connections = module.get(McpConnectionRepository);
  });

  beforeEach(() => {
    grant = undefined;
    sent = [];
    asked = [];
    agentAnswer = (body, caller) => {
      asked.push({ body, caller });
      return Promise.resolve({
        threadId: body.threadId ?? `thread-${asked.length}`,
        message: { content: `**Answer ${asked.length}** [chart](/app/x)` },
      });
    };
    telegramAnswer = () => Response.json({ ok: true, result: {} });
    jest.spyOn(global, 'fetch').mockImplementation((url, init) => {
      // "typing…" is not an answer.
      const href =
        typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
      if (href.endsWith('/sendChatAction'))
        return Promise.resolve(telegramAnswer());
      // TelegramClient always sends a JSON string body.
      sent.push(JSON.parse(init?.body as string) as (typeof sent)[number]);
      return Promise.resolve(telegramAnswer());
    });
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await app?.close();
    sandbox?.dispose();
    await client?.end();
    await admin?.unsafe(`drop schema ${namespace} cascade`);
    await admin?.end();
  });

  /** One text message in a private chat, as Telegram posts it. */
  function say(chatId: number, text: string, secret: string | null = SECRET) {
    const post = request(app.getHttpServer())
      .post('/telegram/webhook')
      .send({
        update_id: Math.floor(Math.random() * 1e9),
        message: {
          message_id: 1,
          chat: { id: chatId, type: 'private' },
          from: { id: chatId, username: `user${chatId}` },
          text,
        },
      });
    return secret === null
      ? post
      : post.set('X-Telegram-Bot-Api-Secret-Token', secret);
  }

  /** What the bot answered the last message. */
  const lastReply = () => sent.at(-1)?.text ?? '';

  async function linkCode(userId: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/telegram/link-code')
      .set('Authorization', `Bearer ${userId}`)
      .expect(201);
    const body = res.body as { url: string };
    return new URL(body.url).searchParams.get('start')!;
  }

  async function startAgent(ownerId: string, name: string) {
    const v = await versions.ensureBuiltin('market-switch');
    if (v.status === 'draft')
      await versions.recordGates(v.id, {
        hash: v.sha256,
        passed: true,
        gates: [],
        warnings: [],
      } as unknown as GateReport);
    const run = await runs.startRun({
      ownerId,
      versionId: v.id,
      mode: 'paper',
      assets: ['QQQ'],
      refs: REFS,
      name,
    });
    return run.id;
  }

  const holdsOf = async (ownerId: string, runId: string) =>
    (await runs.getRun(runId, ownerId)).holds.map((h) => h.kind);

  it('rejects an update with a missing or wrong secret and acts on none', async () => {
    const code = await linkCode('alice');
    await say(500, `/start ${code}`, null).expect(403);
    await say(500, `/start ${code}`, 'wrong-secret-for-tests!!').expect(403);
    expect(sent).toEqual([]);
    expect(await links.findByChat(500)).toBeUndefined();
    // The code was never claimed, so the right secret still links.
    await say(500, `/start ${code}`).expect(200);
    expect((await links.findByChat(500))?.userId).toBe('alice');
    expect(lastReply()).toMatch(/^Linked/);
  });

  it('links from settings, shows the username, and unlinks from the chat', async () => {
    const code = await linkCode('carol');
    const status = () =>
      request(app.getHttpServer())
        .get('/telegram/link')
        .set('Authorization', 'Bearer carol')
        .expect(200);
    expect((await status()).body).toEqual({ enabled: true, linked: false });

    await say(600, `/start ${code}`).expect(200);
    expect((await status()).body).toEqual({
      enabled: true,
      linked: true,
      username: 'user600',
      trading: { enabled: false },
    });

    await say(600, '/unlink').expect(200);
    expect((await status()).body).toEqual({ enabled: true, linked: false });
    await say(600, '/agents').expect(200);
    expect(lastReply()).toMatch(/isn’t linked to Oren/);
  });

  it('binds a code claimed twice at once only once', async () => {
    const code = await linkCode('dana');
    const results = await Promise.all([
      links.claimAndLink(hashLinkCode(code), {
        chatId: 701,
        telegramUserId: 701,
      }),
      links.claimAndLink(hashLinkCode(code), {
        chatId: 702,
        telegramUserId: 702,
      }),
    ]);
    expect(results.map((r) => r.kind).sort()).toEqual(['linked', 'refused']);
    const linked = await Promise.all([
      links.findByChat(701),
      links.findByChat(702),
    ]);
    expect(linked.filter(Boolean)).toHaveLength(1);
  });

  it('refuses used, expired and unknown codes with the same answer', async () => {
    const code = await linkCode('erin');
    await say(801, `/start ${code}`).expect(200);
    expect(lastReply()).toMatch(/^Linked/);
    await say(802, `/start ${code}`).expect(200);
    const refused = 'That link has expired. Make a new one in Oren settings.';
    expect(lastReply()).toBe(refused);

    await links.createCode(
      'erin',
      hashLinkCode('expired-code'),
      new Date(Date.now() - 1000),
    );
    await say(802, '/start expired-code').expect(200);
    expect(lastReply()).toBe(refused);
    await say(802, '/start never-issued').expect(200);
    expect(lastReply()).toBe(refused);
    expect(await links.findByChat(802)).toBeUndefined();
  });

  it('refuses to link a chat bound to another account, and keeps the code', async () => {
    await say(901, `/start ${await linkCode('frank')}`).expect(200);
    const code = await linkCode('gina');
    await say(901, `/start ${code}`).expect(200);
    expect(lastReply()).toMatch(/linked to another Oren account/);
    expect((await links.findByChat(901))?.userId).toBe('frank');
    // Gina's code was not spent on the refusal.
    await say(902, `/start ${code}`).expect(200);
    expect((await links.findByChat(902))?.userId).toBe('gina');
  });

  it("pauses and resumes only the chat's own account's agent", async () => {
    const mine = await startAgent('alice', 'Steady QQQ');
    const theirs = await startAgent('bob', 'Steady QQQ');
    const bobOnly = await startAgent('bob', 'Night owl');
    await say(1001, `/start ${await linkCode('alice')}`).expect(200);

    await say(1001, '/pause steady   qqq').expect(200);
    expect(lastReply()).toMatch(/^Paused Steady QQQ/);
    expect(await holdsOf('alice', mine)).toEqual(['user']);
    expect(await holdsOf('bob', theirs)).toEqual([]);

    await say(1001, '/pause Night owl').expect(200);
    expect(lastReply()).toMatch(/no agent called “Night owl”/);
    expect(await holdsOf('bob', bobOnly)).toEqual([]);

    await say(1001, '/agents').expect(200);
    expect(lastReply()).toMatch(/^Steady QQQ · paper · on hold/);
    expect(lastReply()).not.toMatch(/Night owl/);

    await say(1001, '/resume Steady QQQ').expect(200);
    expect(lastReply()).toMatch(/^Resumed Steady QQQ/);
    expect(await holdsOf('alice', mine)).toEqual([]);
  });

  // Catches a chat acting for an account other than its link's, a lost
  // conversation between messages, and /new not starting a fresh one.
  it('sends plain messages to Oren as the linked account and keeps one conversation per chat', async () => {
    await say(1201, 'what is QQQ doing?').expect(200);
    expect(lastReply()).toMatch(/isn’t linked to Oren/);
    expect(asked).toEqual([]);

    await say(1201, `/start ${await linkCode('ivy')}`).expect(200);
    await say(1201, 'what is QQQ doing?').expect(200);
    await say(1201, 'and my agents?').expect(200);
    await chat.drain();
    const called = asked.map(({ body, caller }) => [
      body,
      { ...caller, extraTools: caller.extraTools?.map((tool) => tool.name) },
    ]);
    // Without consent in Settings, trades are prepared for approval in Oren.
    const tradeTools = ['prepareTrade', 'getTradeStatus'];
    expect(called).toEqual([
      [
        {
          walletAddress: 'wallet-ivy',
          message: 'what is QQQ doing?',
          model: 'test',
        },
        { userId: 'ivy', surface: 'telegram', extraTools: tradeTools },
      ],
      [
        {
          walletAddress: 'wallet-ivy',
          message: 'and my agents?',
          model: 'test',
          threadId: 'thread-1',
        },
        { userId: 'ivy', surface: 'telegram', extraTools: tradeTools },
      ],
    ]);
    expect(sent.at(-2)?.text).toBe('Answer 1 chart (https://app.test/app/x)');

    await say(1201, '/new').expect(200);
    await say(1201, 'start over').expect(200);
    await chat.drain();
    expect(asked.at(-1)?.body.threadId).toBeUndefined();
    expect((await links.findByChat(1201))?.threadId).toBe('thread-3');
  });

  // Catches signing in chat without the user's consent in Settings, consent
  // that outlives a renewed grant, the link or its 7 days (the chat would
  // still prepare trades to sign in chat that the signer gate then refuses),
  // and the chat's connection showing up among the user's OAuth apps.
  it('signs trades in chat only while turned on in Settings under the active grant', async () => {
    await say(1401, `/start ${await linkCode('kai')}`).expect(200);
    const api = () => request(app.getHttpServer());
    const status = async () =>
      (
        await api()
          .get('/telegram/link')
          .set('Authorization', 'Bearer kai')
          .expect(200)
      ).body as { trading?: { enabled: boolean; until?: string } };
    const toolsOfNextReply = async () => {
      await say(1401, 'buy $5 of QQQ').expect(200);
      await chat.drain();
      return asked.at(-1)?.caller.extraTools?.map((tool) => tool.name);
    };
    expect((await status()).trading).toEqual({ enabled: false });

    await api()
      .post('/telegram/trading')
      .set('Authorization', 'Bearer kai')
      .expect(409);
    grant = {
      status: 'active',
      activatedAt: new Date(Date.now() - 60_000),
      expiresAt: null,
    };
    const on = await api()
      .post('/telegram/trading')
      .set('Authorization', 'Bearer kai')
      .expect(200);
    const { trading } = on.body as { trading: { until: string } };
    expect(trading).toMatchObject({ enabled: true });
    const days = (Date.parse(trading.until) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect(await toolsOfNextReply()).toEqual([
      'prepareTrade',
      'executeTrade',
      'getTradeStatus',
    ]);
    expect(await connections.listActiveForUser('kai')).toEqual([]);

    // A grant renewed after the consent needs the consent again, as the gate does.
    grant = { ...grant, activatedAt: new Date(Date.now() + 1000) };
    expect((await status()).trading).toEqual({ enabled: false });
    grant = { ...grant, activatedAt: new Date(Date.now() - 60_000) };
    expect((await status()).trading?.enabled).toBe(true);

    // Consent given 8 days ago has run out: the chat goes back to approval links.
    await client`update mcp_connections
      set created_at = now() - interval '8 days'
      where user_id = 'kai' and revoked_at is null`;
    grant = { ...grant, activatedAt: new Date(Date.now() - 9 * 86_400_000) };
    expect((await status()).trading).toEqual({ enabled: false });
    expect(await toolsOfNextReply()).toEqual([
      'prepareTrade',
      'getTradeStatus',
    ]);
    expect(
      (await connections.findActiveForClient('kai', TELEGRAM_CLIENT_ID))
        ?.scopes,
    ).toBe('oren.read oren.trade.prepare');

    await say(1401, '/unlink').expect(200);
    expect(
      await connections.findActiveForClient('kai', TELEGRAM_CLIENT_ID),
    ).toBeUndefined();
    await say(1401, `/start ${await linkCode('kai')}`).expect(200);
    expect((await status()).trading).toEqual({ enabled: false });
    expect(await toolsOfNextReply()).toEqual([
      'prepareTrade',
      'getTradeStatus',
    ]);
  });

  // Catches every message failing for good once the saved thread stops being usable.
  it('starts a new conversation when the saved one is refused', async () => {
    await say(1301, `/start ${await linkCode('jay')}`).expect(200);
    await links.setThread(1301, 'gone');
    const answer = agentAnswer;
    agentAnswer = (body, caller) =>
      body.threadId === 'gone'
        ? Promise.reject(new BadRequestException('threadId not found'))
        : answer(body, caller);
    await say(1301, 'hello').expect(200);
    await chat.drain();
    expect(asked.map(({ body }) => body.threadId)).toEqual([undefined]);
    expect((await links.findByChat(1301))?.threadId).toBe('thread-1');
    expect(lastReply()).toMatch(/^Answer 1/);
  });

  it('turns a 429 into a retryable error with retry_after, and a 403 into an inactive link', async () => {
    await say(1101, `/start ${await linkCode('hana')}`).expect(200);

    telegramAnswer = () =>
      Response.json(
        { ok: false, error_code: 429, parameters: { retry_after: 17 } },
        { status: 429 },
      );
    const limited = await telegram
      .sendMessage(1101, 'hi')
      .catch((e: unknown) => e);
    expect(limited).toBeInstanceOf(TelegramRateLimitedError);
    expect(limited).toMatchObject({ retryable: true, retryAfterSeconds: 17 });
    expect((await links.findByChat(1101))?.active).toBe(true);

    telegramAnswer = () =>
      Response.json({ ok: false, error_code: 403 }, { status: 403 });
    const blocked = await telegram
      .sendMessage(1101, 'hi')
      .catch((e: unknown) => e);
    expect(blocked).toBeInstanceOf(TelegramChatBlockedError);
    expect(String((blocked as Error).message)).not.toContain(TOKEN);
    expect((await links.findByChat(1101))?.active).toBe(false);
  });
});
