import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  ScheduledJobs,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  readClientIdentity,
  type ClientIdentity,
  type ClientRequest,
} from './client-identity';
import { clientLimitBuckets } from './client-limit.buckets';
import {
  CLIENT_LIMIT_POLICIES,
  longestClientLimitWindowMs,
  type ClientLimitAction,
} from './client-limit.policies';
import { ClientLimitRepository } from './client-limit.repository';

export type { ClientLimitAction } from './client-limit.policies';

/** The hits one admitted request recorded; hand it back to `release` to refund them. */
export interface ClientLimitTicket {
  action: ClientLimitAction;
  ids: number[];
}

export type ClientLimitResult =
  | { ok: true; ticket: ClientLimitTicket }
  | { ok: false; retryAfterSeconds: number };

const HOUR = 60 * 60_000;

/**
 * Shared abuse limiter for work that costs Oren money per request (paid
 * provider reads). Limits are per network, device, fingerprint and
 * fingerprint + agent; see README.md in this folder.
 */
@Injectable()
export class ClientLimiter implements OnModuleInit {
  private readonly logger = new Logger(ClientLimiter.name);
  private readonly secret: string;
  readonly pruneJob: ScheduledJob;

  constructor(
    @Inject(APP_ENV) env: Pick<AppEnv, 'CLIENT_LIMIT_SECRET'>,
    private readonly repository: ClientLimitRepository,
    jobs: ScheduledJobs,
  ) {
    this.secret = env.CLIENT_LIMIT_SECRET;
    this.pruneJob = jobs.register({
      name: 'client-limit-prune',
      intervalMs: HOUR,
      firstRunAfterMs: 60_000,
      // Only deletes expired limiter rows; previews keep their table small too.
      runInPreview: true,
      run: async () => {
        await this.prune();
      },
    });
  }

  onModuleInit() {
    this.pruneJob.start();
  }

  /** The hashed identity of this request. */
  identify(request: ClientRequest): ClientIdentity {
    return readClientIdentity(request, this.secret);
  }

  /** Charges one unit of `action` to every bucket the client falls in, or refuses. */
  async take(
    action: ClientLimitAction,
    identity: ClientIdentity,
  ): Promise<ClientLimitResult> {
    const policy = CLIENT_LIMIT_POLICIES[action];
    const claim = await this.repository.take({
      action,
      buckets: clientLimitBuckets(policy, identity, this.secret),
      windowMs: policy.windowMs,
    });
    if (claim.ok) return { ok: true, ticket: { action, ids: claim.ids } };
    // Bucket kind only: hashes are not useful in logs and stay out of them.
    this.logger.log(
      `Client limit refused: action=${action} bucket=${claim.kind} retryAfterSeconds=${claim.retryAfterSeconds}`,
    );
    return { ok: false, retryAfterSeconds: claim.retryAfterSeconds };
  }

  /**
   * Refunds an admitted request whose work turned out free. Never throws: a
   * failed refund only leaves the client charged until the window passes.
   */
  async release(ticket: ClientLimitTicket): Promise<void> {
    try {
      await this.repository.release(ticket.action, ticket.ids);
    } catch (error) {
      this.logger.warn(
        `Client limit release failed: action=${ticket.action} hits=${ticket.ids.length} error=${error instanceof Error ? error.name : 'NonError'}`,
      );
    }
  }

  /** Deletes hits older than the longest policy window. Run by the hourly job. */
  async prune(now = Date.now()): Promise<number> {
    const removed = await this.repository.prune(
      new Date(now - longestClientLimitWindowMs()),
    );
    if (removed)
      this.logger.debug(`Client limit hits pruned: removed=${removed}`);
    return removed;
  }
}
