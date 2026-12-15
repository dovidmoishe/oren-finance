import { Logger } from '@nestjs/common';
import { ScheduledJobs } from '../common/jobs/scheduled-jobs';
import type { ClientLimitRepository } from './client-limit.repository';
import { ClientLimiter } from './client-limiter';

const SECRET = 'test-client-limit-secret-0123456789abcdef';

function limiter(repository: Partial<ClientLimitRepository>) {
  return new ClientLimiter(
    { CLIENT_LIMIT_SECRET: SECRET },
    repository as ClientLimitRepository,
    new ScheduledJobs(),
  );
}

describe('ClientLimiter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns a ticket for the recorded hits', async () => {
    const take = jest.fn().mockResolvedValue({ ok: true, ids: [7, 8] });
    const subject = limiter({ take });
    const identity = subject.identify({ headers: {}, ip: '198.51.100.4' });
    await expect(subject.take('x-card-read', identity)).resolves.toEqual({
      ok: true,
      ticket: { action: 'x-card-read', ids: [7, 8] },
    });
    expect(take).toHaveBeenCalledWith({
      action: 'x-card-read',
      windowMs: 86_400_000,
      buckets: [
        expect.objectContaining({ kind: 'net', limit: 6 }),
        expect.objectContaining({ kind: 'nodev', limit: 2 }),
      ],
    });
  });

  it('logs a refusal with the bucket kind only', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const subject = limiter({
      take: jest
        .fn()
        .mockResolvedValue({ ok: false, retryAfterSeconds: 60, kind: 'net' }),
    });
    const identity = subject.identify({ headers: {}, ip: '198.51.100.4' });
    await expect(subject.take('x-card-read', identity)).resolves.toEqual({
      ok: false,
      retryAfterSeconds: 60,
    });
    const line = String(log.mock.calls.at(-1)?.[0]);
    expect(line).toContain('bucket=net');
    expect(line).not.toContain('198.51.100.4');
    expect(line).not.toContain(identity.network);
  });

  it('release never throws and logs the failure with context', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    class DbDown extends Error {
      override name = 'DbDown';
    }
    const subject = limiter({
      release: jest.fn().mockRejectedValue(new DbDown('connection string')),
    });
    await expect(
      subject.release({ action: 'x-card-read', ids: [1, 2, 3] }),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Client limit release failed: action=x-card-read hits=3 error=DbDown',
    );
  });

  it('prunes rows older than the longest window', async () => {
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    const prune = jest.fn().mockResolvedValue(4);
    const now = Date.UTC(2026, 11, 10);
    await expect(limiter({ prune }).prune(now)).resolves.toBe(4);
    expect(prune).toHaveBeenCalledWith(new Date(now - 86_400_000));
  });
});
