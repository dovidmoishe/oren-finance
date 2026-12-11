import { Controller, INestApplication, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { configureHttp } from './configure-http';
import { CLIENT_IDENTITY_HEADERS } from './cors';

@Controller('probe')
class ProbeController {
  @Post()
  probe() {
    return { ok: true };
  }
}

describe('API CORS', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ProbeController],
    }).compile();
    const express = moduleRef.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureHttp(express, {
      CORS_ORIGIN: 'https://oren.finance',
      MCP_OAUTH_ENABLED: undefined,
    });
    app = express;
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('lets the app send the client limiter headers', async () => {
    const response = await request(app.getHttpServer() as Server)
      .options('/api/probe')
      .set('Origin', 'https://oren.finance')
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        `content-type,authorization,${CLIENT_IDENTITY_HEADERS.join(',')}`,
      )
      .expect(204);
    expect(response.headers['access-control-allow-origin']).toBe(
      'https://oren.finance',
    );
    const allowed = String(response.headers['access-control-allow-headers'])
      .toLowerCase()
      .split(',');
    for (const name of CLIENT_IDENTITY_HEADERS) expect(allowed).toContain(name);
  });

  it('lets the browser read Retry-After', async () => {
    const response = await request(app.getHttpServer() as Server)
      .post('/api/probe')
      .set('Origin', 'https://oren.finance')
      .expect(201);
    expect(response.headers['access-control-expose-headers']).toBe(
      'Retry-After',
    );
  });
});
