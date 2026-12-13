import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { sql } from 'drizzle-orm';
import { reportError } from '../common/error-reporting/error-reporting';
import { PricePolling } from './alerts';
import { LaneFailureReporter } from './lane-failures';
import { MorningBrief } from './brief';
import { NotificationDelivery } from './delivery';
import { NotificationJobs, type Kind } from './jobs';
import { ReleaseReminderScan } from './reminders';
import { MINUTE_MS } from './schedule';
import { NotificationConfig, type NotificationSettings } from './settings';

const lanes = {
  brief: 2,
  'brief-email': 2,
  'alert-email': 2,
  'reminder-email': 2,
  'receipt-email': 2,
  'price-scan': 1,
} as const;

type Lane = keyof typeof lanes;
const outboxLanes: Kind[] = [
  'alert-email',
  'receipt-email',
  'reminder-email',
  'brief-email',
  'brief',
];

/** Idle when every feature is off. Pilot accounts are required only for private price alerts. */
export function notificationWorkerStartup(
  config: NotificationSettings,
): 'idle' | 'ready' {
  if (!config.briefs && !config.alerts && !config.receipts) return 'idle';
  const needsPilot = config.alerts && !config.alertsPublic;
  if (
    !config.redisUrl ||
    ((config.briefs || config.alerts) && !config.tokensPerMinute) ||
    !config.emailPerMinute ||
    (needsPilot && !config.pilotUsers.size)
  ) {
    throw new Error(
      needsPilot
        ? 'Notification Redis, provider budgets and pilot accounts are required'
        : 'Notification Redis and provider budgets are required',
    );
  }
  return 'ready';
}

@Injectable()
export class NotificationWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationWorker.name);
  private readonly queues = new Map<Lane, Queue<Record<string, never>>>();
  private readonly workers: Worker[] = [];
  private connections: Redis[] = [];
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private lastMinute = -1;
  private readonly dispatchFailureLog = { at: 0, key: '' };
  private readonly laneFailures = new LaneFailureReporter();

  constructor(
    private readonly jobs: NotificationJobs,
    private readonly brief: MorningBrief,
    private readonly delivery: NotificationDelivery,
    private readonly polling: PricePolling,
    private readonly reminders: ReleaseReminderScan,
    private readonly config: NotificationConfig,
  ) {}

  onApplicationBootstrap() {
    this.logger.log(senviokConfigSummary(this.config.env));
    const config = this.config.settings();
    if (notificationWorkerStartup(config) === 'idle') {
      this.logger.log('Notification features are disabled');
      // A disabled process should not enter a restart loop under Compose.
      // `restart: unless-stopped` would restart a clean exit, so stay up.
      this.timer = setInterval(() => {}, 60_000);
      return;
    }
    if (!config.redisUrl) {
      throw new Error('Notification Redis and provider budgets are required');
    }
    const producer = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      commandTimeout: 5000,
    });
    const consumer = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
    this.connections = [producer, consumer];
    for (const connection of this.connections) {
      connection.on('error', () =>
        this.logger.warn('Notification Redis connection unavailable'),
      );
    }
    for (const lane of Object.keys(lanes) as Lane[]) {
      if (!laneEnabled(lane, config)) continue;
      const name = `oren-notification-${lane}`;
      const queue = new Queue<Record<string, never>>(name, {
        connection: producer,
      });
      queue.on('error', () => this.logger.warn(`Queue unavailable: ${lane}`));
      const worker = new Worker(
        name,
        async (item) => {
          if (lane === 'price-scan') {
            const minute = Number(item.id?.replace(/^scan-/, ''));
            if (
              Number.isSafeInteger(minute) &&
              Math.floor(Date.now() / MINUTE_MS) === minute
            ) {
              await this.polling.scan();
            }
            return;
          }
          if (!item.id) return;
          const job = await this.jobs.claim(item.id, lane);
          if (!job) return;
          try {
            if (lane === 'brief') await this.brief.build(job);
            else await this.delivery.send(job);
          } catch (error) {
            // Report before retrying: if the retry throws too, BullMQ's
            // `failed` event reports that one and this one is not lost.
            reportError(error, {
              source: 'notification',
              tags: { lane },
              fingerprint: ['notification', lane, errorName(error)],
            });
            this.logger.warn(
              `Notification job failed before completion: lane=${lane} error=${errorName(error)}`,
            );
            // A failure after handoff leaves state "sending". This retry only
            // touches running jobs; the sweeper handles uncertain sends.
            await this.jobs.retry(job);
          }
        },
        { connection: consumer, concurrency: lanes[lane] },
      );
      worker.on('error', () =>
        this.logger.warn(`Worker connection unavailable: ${lane}`),
      );
      // Scans, claims and retries throw past the processor's catch; BullMQ
      // swallows the rejection, so this is the only place that sees them.
      worker.on('failed', (_item, error) => {
        this.logger.warn(
          `Worker job failed: lane=${lane} error=${errorName(error)}`,
        );
        this.laneFailures.failed(lane, error);
      });
      worker.on('completed', () => this.laneFailures.completed(lane));
      this.queues.set(lane, queue);
      this.workers.push(worker);
    }
    const tick = () => {
      if (this.running) return;
      this.running = this.dispatch()
        .catch((error: unknown) => {
          const failure = notificationDispatchError(error);
          const key = `${failure.code} ${failure.message}`;
          if (
            shouldLogDispatchFailure(this.dispatchFailureLog, key, Date.now())
          ) {
            this.logger.warn(
              `Notification dispatch will retry (${failure.code}): ${failure.message}`,
            );
          }
        })
        .finally(() => {
          this.running = undefined;
        });
    };
    this.timer = setInterval(tick, 5000);
    tick();
  }

  private async dispatch() {
    const config = this.config.settings();
    const now = new Date();
    const minute = Math.floor(now.getTime() / MINUTE_MS);
    if (minute !== this.lastMinute) {
      const missed = config.briefs ? await this.jobs.schedule(now) : 0;
      const uncertain = await this.jobs.sweep();
      // Release reminders follow the price-alert switch. A failed scan must
      // not hold up briefs or alerts; the next minute tries again.
      if (config.alerts) {
        await this.reminders
          .scan(now)
          .catch((error: unknown) =>
            this.logger.warn(
              `Release reminder scan will retry: error=${errorName(error)}`,
            ),
          );
      }
      const [stats] = await this.jobs.db.execute<{
        pending: number;
        lag: number;
      }>(sql`
        select count(*)::int as pending,
        coalesce(greatest(0, extract(epoch from (now() - min(run_after)))), 0)::int as lag
        from notification_jobs where state = 'pending' and run_after <= now()`);
      this.logger.log(
        `notification queue pending=${stats.pending} lag_seconds=${stats.lag} newly_uncertain=${uncertain} missed_schedules=${missed}`,
      );
      if (minute % 60 === 0) {
        await this.jobs.db.execute(
          sql`delete from notification_budgets where minute < now() - interval '2 days'`,
        );
      }
      this.lastMinute = minute;
    }
    const scan = this.queues.get('price-scan');
    if (scan)
      await scan.add(
        'scan',
        {},
        {
          jobId: `scan-${minute}`,
          removeOnComplete: { age: 300, count: 10 },
          removeOnFail: { age: 300, count: 10 },
        },
      );
    for (const lane of outboxLanes) {
      const queue = this.queues.get(lane);
      if (!queue) continue;
      for (const job of await this.jobs.pending(lane)) {
        await queue.add(
          lane,
          {},
          { jobId: job.id, removeOnComplete: true, removeOnFail: true },
        );
      }
    }
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
    await Promise.allSettled(this.workers.map((worker) => worker.close()));
    await Promise.allSettled(
      [...this.queues.values()].map((queue) => queue.close()),
    );
    for (const connection of this.connections) connection.disconnect();
  }
}

function laneEnabled(lane: Lane, config: NotificationSettings) {
  if (lane === 'brief' || lane === 'brief-email') return config.briefs;
  if (lane === 'receipt-email') return config.receipts;
  return config.alerts;
}

/**
 * Presence only. The key value is never included. The sender is reduced to
 * its domain so a bad mailbox or domain can be spotted without logging it.
 */
export function senviokConfigSummary(env: {
  SENVIOK_API_KEY?: string;
  SENVIOK_FROM?: string;
}) {
  const apiKey = env.SENVIOK_API_KEY?.trim() ? 'present' : 'missing';
  const from = env.SENVIOK_FROM?.trim() ?? '';
  return `senviok config api_key=${apiKey} from=${from ? 'present' : 'missing'} from_domain=${senderDomain(from)}`;
}

function senderDomain(from: string) {
  if (!from) return 'missing';
  const address = /<([^<>]+)>/.exec(from)?.[1]?.trim() ?? from;
  const at = address.lastIndexOf('@');
  if (at <= 0 || at === address.length - 1) return 'invalid';
  const domain = address
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .replace(/\s+.*/, '');
  if (
    !/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(domain) ||
    domain.includes('..')
  ) {
    return 'invalid';
  }
  return domain;
}

export const DISPATCH_LOG_INTERVAL_MS = 60_000;

/** Log the first failure immediately, then the same failure at most once a minute. */
export function shouldLogDispatchFailure(
  state: { at: number; key: string },
  key: string,
  now: number,
) {
  if (state.key === key && now - state.at < DISPATCH_LOG_INTERVAL_MS)
    return false;
  state.at = now;
  state.key = key;
  return true;
}

/**
 * SQLSTATE plus a one-line driver message. Drizzle's wrapper includes the
 * query and parameters, so those stay out of the log.
 */
export function notificationDispatchError(error: unknown) {
  let code = 'unknown';
  let message = 'notification dispatch failed';
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const record = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (typeof record.code === 'string' && /^[0-9A-Z]{5}$/.test(record.code)) {
      code = record.code;
      message = safeDispatchMessage(record.message);
    }
    current = record.cause;
  }
  if (code === 'unknown' && error instanceof Error)
    message = safeDispatchMessage(error.message);
  return { code, message };
}

function safeDispatchMessage(value: unknown) {
  if (typeof value !== 'string') return 'notification dispatch failed';
  const line = value.split('\n')[0]?.trim() ?? '';
  if (
    !line ||
    line.length > 180 ||
    /params:|failed query|postgres(?:ql)?:\/\//i.test(line)
  ) {
    return 'notification dispatch failed';
  }
  return line;
}

/** Class name only: provider errors can embed request data. */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'NonError';
}
