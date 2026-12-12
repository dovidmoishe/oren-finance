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
import { budgetKey, initErrorReporting, reportError } from './error-reporting';

/**
 * The real Sentry SDK with only the network faked: what these tests read is
 * exactly what would be sent.
 */
const sent: Event[] = [];

/** Process listeners Sentry adds, removed after this file. */
let rejectionListeners: NodeJS.UnhandledRejectionListener[] = [];
let exceptionListeners: NodeJS.UncaughtExceptionListener[] = [];

beforeAll(() => {
  const rejectionsBefore = process.listeners('unhandledRejection');
  const exceptionsBefore = process.listeners('uncaughtException');
  initErrorReporting({
    dsn: 'https://public@o1.ingest.sentry.io/1',
    service: 'api',
    environment: 'test',
    release: 'abc123',
    hourlyLimitPerFingerprint: 3,
    transport: (options) =>
      Sentry.createTransport(options, (request) => {
        for (const [header, payload] of parseEnvelope(request.body)[1])
          if (header.type === 'event') sent.push(payload as Event);
        return Promise.resolve({ statusCode: 200 });
      }),
  });
  rejectionListeners = process
    .listeners('unhandledRejection')
    .filter((listener) => !rejectionsBefore.includes(listener));
  exceptionListeners = process
    .listeners('uncaughtException')
    .filter((listener) => !exceptionsBefore.includes(listener));
});

beforeEach(() => {
  sent.length = 0;
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

afterAll(async () => {
  for (const listener of rejectionListeners)
    process.removeListener('unhandledRejection', listener);
  for (const listener of exceptionListeners)
    process.removeListener('uncaughtException', listener);
  await Sentry.close();
});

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
  it('reports the 1st, 3rd and 10th consecutive failures only', async () => {
    const job = new ScheduledJobs().register({
      name: 'price-poll',
      intervalMs: 60_000,
      run: () => Promise.reject(new RangeError('quote out of range')),
    });
    for (let pass = 0; pass < 12; pass += 1) await job.run();

    const events = await delivered();
    // Delivery order is not guaranteed; compare the set of counts.
    const counts = events.map((event) =>
      Number(event.tags?.consecutiveFailures),
    );
    expect(counts.sort((a, b) => a - b)).toEqual([1, 3, 10]);
    expect(events[0].fingerprint).toEqual(['job', 'price-poll', 'RangeError']);
  });
});

describe('quota protection', () => {
  // Every database error ends in the same library frame. Keyed on that, one
  // noisy query would hide a different bug on another route for the hour.
  it('counts errors by route and our own innermost frame, not library frames', () => {
    const event = (route: string, ownFrame: string) => ({
      type: undefined,
      tags: { source: 'http', route },
      exception: {
        values: [
          {
            type: 'DrizzleQueryError',
            stacktrace: {
              frames: [
                { filename: `/app/dist/src/${ownFrame}.js`, in_app: true },
                {
                  filename: '/app/node_modules/pg/lib/client.js',
                  in_app: false,
                },
              ],
            },
          },
        ],
      },
    });
    const portfolio = budgetKey(
      event('/api/portfolio', 'portfolio.repository'),
    );
    expect(budgetKey(event('/api/alerts', 'portfolio.repository'))).not.toBe(
      portfolio,
    );
    expect(budgetKey(event('/api/portfolio', 'holdings.repository'))).not.toBe(
      portfolio,
    );
    expect(budgetKey(event('/api/portfolio', 'portfolio.repository'))).toBe(
      portfolio,
    );
  });

  // A hot loop throwing the same error must stop at the hourly cap.
  it('drops repeats of one fingerprint past the hourly limit', async () => {
    for (let i = 0; i < 5; i += 1)
      reportError(new Error(`loop ${i}`), {
        source: 'notification',
        fingerprint: ['notification', 'email', 'Error'],
      });
    reportError(new Error('different'), { source: 'notification' });

    // Three of the loop (the cap in this file), plus the different error.
    const events = await delivered();
    expect(events).toHaveLength(4);
  });
});

// Last in the file: Sentry closes its client before ending the process.
describe('process crashes', () => {
  // Any unhandledRejection listener stops Node from ending the process, so a
  // reporter in "warn" mode would leave a broken API running.
  it('reports an unhandled rejection, then still ends the process', async () => {
    const exit = jest
      .spyOn(process, 'exit')
      // Stand-in for exit; the real one would end the test run.
      .mockImplementation((() => undefined) as unknown as typeof process.exit);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(rejectionListeners).toHaveLength(1);
    rejectionListeners[0](new Error('lost promise'), Promise.resolve());

    for (let tick = 0; tick < 100 && !exit.mock.calls.length; tick += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(exit).toHaveBeenCalledWith(1);
    expect(sent.map((event) => event.level)).toEqual(['fatal']);
  });
});
