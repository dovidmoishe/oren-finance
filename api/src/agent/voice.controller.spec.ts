import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { fakeSession } from '../auth/auth-session.testing';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { SessionGuard } from '../auth/session.guard';
import { OPENAI_CLIENT } from './openai.provider';
import { VoiceController, VoiceService } from './voice.controller';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('voice drafts', () => {
  let app: INestApplication;
  const create = jest.fn();
  const clip = Buffer.from('0000ftypM4A ');
  const post = () =>
    request(app.getHttpServer() as Server).post('/agent/transcribe');
  const upload = (audio = clip) =>
    post()
      .set('Authorization', 'Bearer test')
      .attach('audio', audio, 'voice.m4a');

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [VoiceController],
      providers: [
        VoiceService,
        {
          provide: OPENAI_CLIENT,
          useValue: { audio: { transcriptions: { create } } },
        },
        {
          provide: PrivyWalletAuth,
          useValue: {
            authenticate(header?: string) {
              if (header !== 'Bearer test') throw new UnauthorizedException();
              return fakeSession({ wallets: [] });
            },
          },
        },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });

  it('blocks anonymous, malformed and oversized recordings before paid transcription', async () => {
    const before = create.mock.calls.length;
    await post().attach('audio', clip, 'voice.m4a').expect(401);
    await upload(Buffer.from('wrong format')).expect(400);
    await upload(Buffer.alloc(1500001)).expect(413);
    expect(create.mock.calls).toHaveLength(before);
  });
  it('returns only editable text and rejects empty or truncated drafts', async () => {
    create
      .mockResolvedValueOnce({ text: '  Buy 2 shares ', usage: 15 })
      .mockResolvedValueOnce({ text: '   ' })
      .mockResolvedValueOnce({ text: 'x'.repeat(4001) });
    await upload().expect(201, { text: 'Buy 2 shares' });
    await upload().expect(400);
    await upload().expect(400);
  });
  it('hides provider errors and accepts a retry', async () => {
    create
      .mockRejectedValueOnce(new Error('private details'))
      .mockResolvedValueOnce({ text: 'hello' });
    const response = await upload().expect(502);
    expect(response.text).not.toContain('private details');
    await upload().expect(201, { text: 'hello' });
  });
});
