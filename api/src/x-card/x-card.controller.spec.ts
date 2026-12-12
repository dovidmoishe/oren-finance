import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { ClientIdentityPipe } from '../abuse/request-client.decorator';
import { ClientLimitGuard } from '../abuse/client-limit.guard';
import { ClientLimiter } from '../abuse/client-limiter';
import { XCardController } from './x-card.controller';
import { XCardService } from './x-card.service';
import { encodeWallCursor } from './x-card.wall-cursor';
import { XCardWallRepository } from './x-card-wall.repository';
import { XCardWallService } from './x-card-wall.service';

describe('X card wall and opt-out routes', () => {
  let app: INestApplication;
  const cards = {
    optOut: jest.fn().mockResolvedValue({ ok: true }),
    get: jest.fn().mockResolvedValue({ id: 'abcdefghijkl' }),
  };
  const wall = {
    page: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
  };
  const limiter = {
    identify: jest.fn(() => ({ network: 'n', agent: 'a' })),
    take: jest.fn(),
    release: jest.fn(),
  };
  const server = () => app.getHttpServer() as Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [XCardController],
      providers: [
        { provide: XCardService, useValue: cards },
        { provide: XCardWallRepository, useValue: wall },
        { provide: ClientLimiter, useValue: limiter },
        XCardWallService,
        ClientLimitGuard,
        ClientIdentityPipe,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    // As configure-http sets it for the app.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    limiter.take.mockResolvedValue({ ok: true, ticket: { ids: [1] } });
  });

  it('serves the wall (not a card named "wall"), revalidated by browsers', async () => {
    const response = await request(server()).get('/x-card/wall').expect(200);
    expect(response.body).toEqual({ total: 0, cards: [] });
    expect(response.headers['cache-control']).toBe(
      'public, max-age=0, s-maxage=30, stale-while-revalidate=30',
    );
    expect(cards.get).not.toHaveBeenCalled();
    expect(wall.page).toHaveBeenCalledWith(undefined, 25);
  });

  it('passes a valid cursor on and refuses junk or extra query fields with a 400', async () => {
    await request(server())
      .get('/x-card/wall')
      .query({ before: encodeWallCursor(40) })
      .expect(200);
    expect(wall.page).toHaveBeenCalledWith(40, 25);
    wall.page.mockClear();
    for (const query of [
      'before=25',
      'before=',
      'before=a&before=b',
      `before=${'a'.repeat(65)}`,
      'cursor=abc',
    ])
      await request(server()).get(`/x-card/wall?${query}`).expect(400);
    expect(wall.page).not.toHaveBeenCalled();
  });

  it('opts a handle out, charged to the client limiter', async () => {
    await request(server())
      .post('/x-card/opt-out')
      .send({ username: '@Dave' })
      .expect(200, { ok: true });
    expect(cards.optOut).toHaveBeenCalledWith('@Dave');
    expect(limiter.take).toHaveBeenCalledWith('x-card-optout', {
      network: 'n',
      agent: 'a',
    });
    expect(
      (await request(server()).post('/x-card/opt-out').send({ username: 'd' }))
        .headers['cache-control'],
    ).toBe('no-store');
  });

  it('refuses a body that is not one username', async () => {
    for (const body of [
      {},
      { username: 42 },
      { username: 'a'.repeat(201) },
      { username: 'dave', extra: true },
    ])
      await request(server()).post('/x-card/opt-out').send(body).expect(400);
    expect(cards.optOut).not.toHaveBeenCalled();
  });

  it('answers 429 without opting out when the client limit is used up', async () => {
    limiter.take.mockResolvedValue({ ok: false, retryAfterSeconds: 60 });
    const response = await request(server())
      .post('/x-card/opt-out')
      .send({ username: 'dave' })
      .expect(429);
    expect(response.headers['retry-after']).toBe('60');
    expect(cards.optOut).not.toHaveBeenCalled();
  });
});
