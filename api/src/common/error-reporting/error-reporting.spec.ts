import {
  BadRequestException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { parseEnvelope, type Event } from '@sentry/core';
import * as Sentry from '@sentry/node';
import { HttpExceptionFilter } from '../filters/http-exception.filter';
import { ScheduledJobs } from '../jobs/scheduled-jobs';
import { initErrorReporting, reportError } from './error-reporting';

/**
 * The real Sentry SDK with only the network faked: what these tests read is
 * exactly what would be sent.
 */
const sent: Event[] = [];

beforeAll(() => {
  initErrorReporting({
    dsn: 'https://public@o1.ingest.sentry.io/1',
    service: 'api',
    environment: 'test',
    release: 'abc123',
    hourlyLimitPerFingerprint: 2,
    transport: (options) =>
      Sentry.createTransport(options, (request) => {
        for (const [header, payload] of parseEnvelope(request.body)[1])
          if (header.type === 'event') sent.push(payload as Event);
        return Promise.resolve({ statusCode: 200 });
      }),
  });
});

beforeEach(() => {
  sent.length = 0;
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => Sentry.close());

async function delivered(): Promise<Event[]> {
  await Sentry.flush(1_000);
  return [...sent];
}

function handle(exception: unknown): void {
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({
        method: 'GET',
        url: '/api/portfolio/7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
        route: { path: '/api/portfolio/:wallet' },
      }),
    }),
  } as unknown as ArgumentsHost;
  new HttpExceptionFilter().catch(exception, host);
}

describe('HTTP error reporting', () => {
  // Client errors and deliberate unavailability are not bugs; reporting them
  // would use up the quota and bury real failures.
  it('reports unexpected errors with the route pattern, and never 4xx or 503', async () => {
    handle(new BadRequestException('bad amount'));
    handle(new NotFoundException());
    handle(new ServiceUnavailableException('trading paused'));
    handle(new TypeError('Cannot read properties of undefined'));

    const events = await delivered();
    expect(events).toHaveLength(1);
    expect(events[0].exception?.values?.[0].type).toBe('TypeError');
    expect(events[0].tags).toMatchObject({
      source: 'http',
      service: 'api',
      method: 'GET',
      route: '/api/portfolio/:wallet',
    });
    expect(events[0].release).toBe('abc123');
    expect(JSON.stringify(events[0])).not.toContain('7xKXtg2CW87d97');
  });
});

describe('background job reporting', () => {
  // A job failing every minute must report the start of an outage, not
  // every pass.
  it('reports the first and third consecutive failures only', async () => {
    const job = new ScheduledJobs().register({
      name: 'price-poll',
      intervalMs: 60_000,
      run: () => Promise.reject(new RangeError('quote out of range')),
    });
    for (let pass = 0; pass < 4; pass += 1) await job.run();

    const events = await delivered();
    expect(events.map((event) => event.tags?.consecutiveFailures)).toEqual([
      1, 3,
    ]);
    expect(events[0].fingerprint).toEqual(['job', 'price-poll', 'RangeError']);
  });
});

describe('quota protection', () => {
  // A hot loop throwing the same error must stop at the hourly cap.
  it('drops repeats of one fingerprint past the hourly limit', async () => {
    for (let i = 0; i < 5; i += 1)
      reportError(new Error(`loop ${i}`), {
        source: 'notification',
        fingerprint: ['notification', 'email', 'Error'],
      });
    reportError(new Error('different'), { source: 'notification' });

    const events = await delivered();
    expect(events).toHaveLength(3);
  });
});
