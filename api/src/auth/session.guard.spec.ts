import { Controller, Get, Param, type ExecutionContext } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'node:http';
import request from 'supertest';
import type { AuthSession } from './auth-session';
import {
  CurrentSession,
  CurrentUserId,
  OptionalUserId,
  type SessionRequest,
} from './current-session.decorator';
import { PrivyWalletAuth } from './privy-wallet-auth';
import { OptionalSession, Public, SessionOnly } from './public.decorator';
import { SessionGuard } from './session.guard';

const verify = jest.fn();
const getUser = jest.fn();
jest.mock('@privy-io/node', () => ({
  PrivyClient: jest.fn().mockImplementation(() => ({
    utils: () => ({ auth: () => ({ verifyAccessToken: verify }) }),
    users: () => ({ _get: getUser }),
  })),
}));

@Controller('probe')
class ProbeController {
  // Public: test route standing in for health and market data.
  @Public()
  @Get('public')
  open() {
    return { ok: true };
  }

  @Get('me')
  me(@CurrentSession() session: AuthSession) {
    return { userId: session.userId, wallets: session.wallets };
  }

  @Get('wallets/:wallet')
  wallet(
    @CurrentSession() session: AuthSession,
    @Param('wallet') wallet: string,
  ) {
    return { wallet: session.requireWallet(wallet) };
  }

  // Public: test route standing in for a page anyone can use that records who asked.
  @Public()
  @OptionalSession()
  @Get('maybe')
  maybe(@OptionalUserId() userId: string | undefined) {
    return { userId: userId ?? null };
  }

  // Public: without @OptionalSession() a public route never reads a token.
  @Public()
  @Get('public-id')
  publicId(@OptionalUserId() userId: string | undefined) {
    return { userId: userId ?? null };
  }

  @SessionOnly()
  @Get('hot')
  hot(@CurrentUserId() userId: string) {
    return { userId };
  }
}

describe('SessionGuard', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProbeController],
      providers: [
        {
          provide: PrivyWalletAuth,
          useValue: new PrivyWalletAuth('app', 'secret'),
        },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
    http = request(app.getHttpServer() as Server);
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    verify.mockImplementation((token: string) =>
      token === 'good'
        ? Promise.resolve({ user_id: 'did:privy:alice' })
        : Promise.reject(new Error('bad signature')),
    );
    getUser.mockResolvedValue({
      linked_accounts: [
        { type: 'wallet', chain_type: 'solana', address: 'alice-wallet' },
        { type: 'wallet', chain_type: 'ethereum', address: 'evm-wallet' },
      ],
    });
  });

  it('lets public routes through without a token', async () => {
    await http.get('/probe/public').expect(200, { ok: true });
    expect(verify).not.toHaveBeenCalled();
  });

  it('protects every other route by default', async () => {
    await http.get('/probe/me').expect(401);
    await http.get('/probe/me').set('Authorization', 'Basic abc').expect(401);
    expect(verify).not.toHaveBeenCalled();
  });

  it('rejects an invalid or expired token with 401', async () => {
    await http
      .get('/probe/me')
      .set('Authorization', 'Bearer forged')
      .expect(401);
    expect(getUser).not.toHaveBeenCalled();
  });

  it('hands the verified identity to the handler, loading the user once', async () => {
    await http
      .get('/probe/me')
      .set('Authorization', 'Bearer good')
      .expect(200, { userId: 'did:privy:alice', wallets: ['alice-wallet'] });
    expect(getUser).toHaveBeenCalledTimes(1);
  });

  it('returns 403 when the URL names a wallet the session does not own', async () => {
    await http
      .get('/probe/wallets/alice-wallet')
      .set('Authorization', 'Bearer good')
      .expect(200, { wallet: 'alice-wallet' });
    await http
      .get('/probe/wallets/bob-wallet')
      .set('Authorization', 'Bearer good')
      .expect(403);
    // Only Solana wallets count, whatever the address string.
    await http
      .get('/probe/wallets/evm-wallet')
      .set('Authorization', 'Bearer good')
      .expect(403);
  });

  it('answers 503, not 401, when Privy cannot load the user', async () => {
    getUser.mockRejectedValue(new Error('privy down'));
    await http.get('/probe/me').set('Authorization', 'Bearer good').expect(503);
  });

  it('verifies only the token on @SessionOnly routes', async () => {
    await http.get('/probe/hot').expect(401);
    await http
      .get('/probe/hot')
      .set('Authorization', 'Bearer good')
      .expect(200, { userId: 'did:privy:alice' });
    expect(getUser).not.toHaveBeenCalled();
  });

  it('reads a valid token on @OptionalSession routes without loading the user', async () => {
    await http
      .get('/probe/maybe')
      .set('Authorization', 'Bearer good')
      .expect(200, { userId: 'did:privy:alice' });
    expect(getUser).not.toHaveBeenCalled();
  });

  it('treats a missing, invalid or expired token as anonymous on @OptionalSession routes', async () => {
    await http.get('/probe/maybe').expect(200, { userId: null });
    await http
      .get('/probe/maybe')
      .set('Authorization', 'Bearer forged')
      .expect(200, { userId: null });
    await http
      .get('/probe/maybe')
      .set('Authorization', 'Basic abc')
      .expect(200, { userId: null });
  });

  it('stays anonymous, not failing the request, when sign-in is not configured', async () => {
    const guard = new SessionGuard(new Reflector(), new PrivyWalletAuth());
    const request: SessionRequest = {
      headers: { authorization: 'Bearer good' },
    };
    const context = {
      getType: () => 'http',
      getHandler: () =>
        Object.getOwnPropertyDescriptor(ProbeController.prototype, 'maybe')
          ?.value as unknown,
      getClass: () => ProbeController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.session).toBeUndefined();
  });

  it('never reads the token on a plain @Public route', async () => {
    await http
      .get('/probe/public-id')
      .set('Authorization', 'Bearer good')
      .expect(200, { userId: null });
    expect(verify).not.toHaveBeenCalled();
  });
});
