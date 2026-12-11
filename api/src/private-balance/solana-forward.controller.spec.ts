import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';
import request from 'supertest';
import { APP_GUARD } from '@nestjs/core';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { Public } from '../auth/public.decorator';
import { SessionGuard } from '../auth/session.guard';
import { APP_ENV } from '../config/constants';
import { registerSolanaForwardBody } from './gloam-forward';
import { SolanaForwardController } from './solana-forward.controller';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

const RELAYER = '8kvtHN7Ygt53MQPSvhcKMWBVtkrV57qsxMV68oSdRWkd';
// Reading a transaction needs @solana/kit, which is ESM only; its own check
// runs against real mainnet transactions instead. Here the payer is chosen by
// the test through the transaction text.
jest.mock('./gloam-forward', () => {
  const actual: Record<string, unknown> = jest.requireActual('./gloam-forward');
  return {
    ...actual,
    transactionFeePayer: (tx: string) =>
      Promise.resolve(
        tx === 'cmVsYXllZA=='
          ? RELAYER
          : 'SomeOtherPayer1111111111111111111111111111',
      ),
  };
});

/** Stands in for the rest of the API, which must keep getting parsed JSON. */
@Controller('other')
@Public()
class OtherController {
  @Post()
  echo(@Body() body: unknown) {
    return { body };
  }
}

type Seen = {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
};

describe('SolanaForwardController', () => {
  let upstream: Server;
  let seen: Seen[] = [];
  let base: string;
  // The default app serves every test that does not change the env.
  let app: Awaited<ReturnType<typeof boot>>['app'];
  let http: Awaited<ReturnType<typeof boot>>['http'];

  beforeAll(async () => {
    upstream = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        seen.push({
          method: req.method ?? '',
          url: req.url ?? '',
          headers: req.headers,
          body: Buffer.concat(chunks),
        });
        if (req.method === 'GET' && req.url === '/api/solana/relay') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ on: true, funded: true, relayer: RELAYER }));
          return;
        }
        res.writeHead(req.url?.includes('busy') ? 429 : 200, {
          'content-type': 'application/octet-stream',
          'spr-tee': '1',
          'retry-after': '3',
          'set-cookie': 'upstream=1',
        });
        res.end(Buffer.from([0, 255, 1, 254]));
      });
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    base = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
    ({ app, http } = await boot());
  });

  beforeEach(() => {
    seen = [];
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  async function boot(enabled = true, partnerKey?: string) {
    const auth = {
      verifyToken: jest.fn((authorization?: string) =>
        authorization === 'Bearer good'
          ? Promise.resolve({ userId: 'did:privy:user', token: 'good' })
          : Promise.reject(new UnauthorizedException()),
      ),
      authenticate: jest.fn(),
    };
    const module = await Test.createTestingModule({
      controllers: [SolanaForwardController, OtherController],
      providers: [
        { provide: PrivyWalletAuth, useValue: auth },
        { provide: APP_GUARD, useClass: SessionGuard },
        {
          provide: APP_ENV,
          useValue: {
            PRIVATE_BALANCE_ENABLED: enabled,
            GLOAM_SOLANA_BASE_URL: base,
            GLOAM_PARTNER_API_KEY: partnerKey,
          },
        },
      ],
    }).compile();
    const app = module.createNestApplication();
    app.setGlobalPrefix('api');
    // Same order as bootstrap(): the raw reader first, then init() where Nest
    // installs its JSON parser.
    registerSolanaForwardBody(app.getHttpAdapter().getInstance() as Express);
    await app.init();
    return { app, auth, http: request(app.getHttpServer() as Server) };
  }

  it('passes an encrypted proof request through byte for byte', async () => {
    const body = Buffer.from([1, 2, 3, 0, 255, 128]);
    const response = await http
      .post('/api/solana/spr/prove/key_1/indexed?wait=1')
      .set('authorization', 'Bearer good')
      .set('content-type', 'application/octet-stream')
      .set('spr-tee', '1')
      .set('spr-tee-enc', 'abcd')
      .set('x-sync', 'true')
      .set('cookie', 'session=1')
      .send(body)
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });

    expect(response.status).toBe(200);
    expect(Buffer.from(response.body as Buffer)).toEqual(
      Buffer.from([0, 255, 1, 254]),
    );
    expect(response.headers['spr-tee']).toBe('1');
    expect(response.headers['access-control-expose-headers']).toBe(
      'content-type, retry-after, spr-tee',
    );
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('/api/solana/spr/prove/key_1/indexed?wait=1');
    expect(seen[0].body).toEqual(body);
    expect(seen[0].headers['spr-tee-enc']).toBe('abcd');
    expect(seen[0].headers['x-sync']).toBe('true');
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it('forwards JSON exactly as sent, and leaves other routes parsed', async () => {
    const text = '{"jsonrpc":"2.0", "id":1,  "method":"getAccountInfo"}';
    await http
      .post('/api/solana/rpc')
      .set('authorization', 'Bearer good')
      .set('content-type', 'application/json')
      .send(text)
      .expect(200);
    expect(seen[0].body.toString()).toBe(text);

    await http
      .post('/api/other')
      .send({ a: 1 })
      .expect(201)
      .expect({ body: { a: 1 } });
  });

  it('relays the status read and the signed transaction', async () => {
    await http
      .get('/api/solana/relay')
      .set('authorization', 'Bearer good')
      .expect(200);
    await http
      .post('/api/solana/relay')
      .set('authorization', 'Bearer good')
      .set('content-type', 'application/json')
      .send('{"tx":"AQID"}')
      .expect(200);
    expect(seen.map((call) => `${call.method} ${call.url}`)).toEqual([
      'GET /api/solana/relay',
      'POST /api/solana/relay',
    ]);
    expect(seen[1].body.toString()).toBe('{"tx":"AQID"}');
  });

  it('hands back an upstream refusal with its status', async () => {
    const response = await http
      .post('/api/solana/spr/busy')
      .set('authorization', 'Bearer good')
      .send('{}');
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('3');
  });

  it('sends nothing upstream without a session, when off, or for a refused call', async () => {
    await http.post('/api/solana/rpc').send('{}').expect(401);
    await http
      .post('/api/solana/rpc')
      .set('authorization', 'Bearer good')
      .set('content-type', 'application/json')
      .send('{"method":"getProgramAccounts"}')
      .expect(403);
    await http
      .post('/api/solana/rpc')
      .set('authorization', 'Bearer good')
      .set('content-type', 'application/json')
      .send('{"method":"sendTransaction"}')
      .expect(400);
    await http
      .get('/api/solana/rpc')
      .set('authorization', 'Bearer good')
      .expect(405);
    await http
      .post('/api/solana/spr/a/..%2f..%2frelay')
      .set('authorization', 'Bearer good')
      .send('{}')
      .expect(404);

    const off = await boot(false);
    try {
      await off.http
        .post('/api/solana/relay')
        .set('authorization', 'Bearer good')
        .send('{"tx":"AQID"}')
        .expect(404);
      // The hot route verifies the token only, never loading the Privy user.
      expect(off.auth.authenticate).not.toHaveBeenCalled();
    } finally {
      await off.app.close();
    }

    expect(seen).toHaveLength(0);
  });

  it('rebroadcasts a transaction the relay paid for, and nothing else', async () => {
    const send = (tx: string) =>
      http
        .post('/api/solana/rpc')
        .set('authorization', 'Bearer good')
        .set('content-type', 'application/json')
        .send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'sendTransaction',
            params: [tx, { encoding: 'base64', skipPreflight: true }],
          }),
        );
    await send('cmVsYXllZA==').expect(200);
    await send('b3RoZXI=').expect(403);
    const forwarded = seen.filter((call) => call.url === '/api/solana/rpc');
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0].body.toString()).toContain('cmVsYXllZA==');
  });

  it('adds the partner key to relay sends only, never to other calls', async () => {
    const keyed = await boot(true, 'gloam_live_test123');
    try {
      await keyed.http
        .post('/api/solana/relay')
        .set('authorization', 'Bearer good')
        .set('content-type', 'application/json')
        .send('{"tx":"AQID"}')
        .expect(200);
      await keyed.http
        .get('/api/solana/relay')
        .set('authorization', 'Bearer good')
        .expect(200);
      await keyed.http
        .post('/api/solana/spr/getEncryptedUtxosByTags')
        .set('authorization', 'Bearer good')
        .send('{}')
        .expect(200);
      const byCall = Object.fromEntries(
        seen.map((call) => [
          `${call.method} ${call.url}`,
          call.headers.authorization,
        ]),
      );
      expect(byCall['POST /api/solana/relay']).toBe(
        'Bearer gloam_live_test123',
      );
      expect(byCall['GET /api/solana/relay']).toBeUndefined();
      expect(
        byCall['POST /api/solana/spr/getEncryptedUtxosByTags'],
      ).toBeUndefined();
    } finally {
      await keyed.app.close();
    }
  });
});
