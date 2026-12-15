import {
  Controller,
  Get,
  Global,
  INestApplication,
  Module,
  Post,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { ScheduledJobs } from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import { hashClientValue, type ClientIdentity } from './client-identity';
import { ClientLimit } from './client-limit.decorator';
import { ClientLimitModule } from './client-limit.module';
import { ClientLimitRepository } from './client-limit.repository';
import { RequestClient } from './request-client.decorator';

const SECRET = 'test-client-limit-secret-0123456789abcdef';

@Controller('limited')
class LimitedController {
  @ClientLimit('x-card-interests')
  @Post()
  make() {
    return { made: true };
  }

  @Get('who')
  who(@RequestClient() client: ClientIdentity) {
    return client;
  }
}

@ClientLimit('x-card-read')
@Controller('both')
class BothController {
  // Applied at class and method: must still charge once.
  @ClientLimit('x-card-read')
  @Post()
  make() {
    return { made: true };
  }
}

@Module({
  imports: [ClientLimitModule],
  controllers: [LimitedController, BothController],
})
class FeatureModule {}

// Stands in for the app's global ConfigModule and JobsModule.
@Global()
@Module({
  providers: [
    { provide: APP_ENV, useValue: { CLIENT_LIMIT_SECRET: SECRET } },
    ScheduledJobs,
  ],
  exports: [APP_ENV, ScheduledJobs],
})
class GlobalsModule {}

describe('@ClientLimit guard and @RequestClient', () => {
  let app: INestApplication;
  const take = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [GlobalsModule, FeatureModule],
    })
      .overrideProvider(ClientLimitRepository)
      .useValue({ take, release: jest.fn(), prune: jest.fn() })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => take.mockReset());

  it('passes under the limit and charges the identity of the request', async () => {
    take.mockResolvedValue({ ok: true, ids: [1, 2] });
    await request(app.getHttpServer() as Server)
      .post('/limited')
      .set('x-oren-device', 'device-id-0000000001')
      .expect(201, { made: true });
    expect(take).toHaveBeenCalledTimes(1);
    const [{ action, buckets }] = take.mock.calls[0] as [
      { action: string; buckets: { kind: string }[] },
    ];
    expect(action).toBe('x-card-interests');
    expect(buckets.map((b) => b.kind)).toEqual(['net', 'dev']);
  });

  it('answers 429 with Retry-After over the limit', async () => {
    take.mockResolvedValue({ ok: false, retryAfterSeconds: 321, kind: 'net' });
    const response = await request(app.getHttpServer() as Server)
      .post('/limited')
      .expect(429);
    expect(response.headers['retry-after']).toBe('321');
    expect(response.body).toMatchObject({ error: 'RATE_LIMITED' });
  });

  it('charges once when applied to both controller and route', async () => {
    take.mockResolvedValue({ ok: true, ids: [3] });
    await request(app.getHttpServer() as Server)
      .post('/both')
      .expect(201);
    expect(take).toHaveBeenCalledTimes(1);
  });

  it('leaves routes without the decorator alone and hands handlers the hashed identity', async () => {
    const response = await request(app.getHttpServer() as Server)
      .get('/limited/who')
      .set('x-oren-fp', 'b'.repeat(64))
      .expect(200);
    expect(take).not.toHaveBeenCalled();
    const body = response.body as ClientIdentity;
    expect(body.fingerprint).toBe(
      hashClientValue(SECRET, 'fingerprint', 'b'.repeat(64)),
    );
    expect(body.device).toBeUndefined();
    expect(body.network).toMatch(/^[0-9a-f]{64}$/);
    expect(body.agent).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(response.body)).not.toContain('b'.repeat(64));
  });
});
