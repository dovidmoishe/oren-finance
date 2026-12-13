import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  backgroundWorkersEnabled,
  deploymentCapabilities,
} from '../../config/deployment';
import { processDeploymentSource } from '../../config/env/source';
import {
  isReportedFailureCount,
  reportError,
} from '../error-reporting/error-reporting';

/**
 * The house pattern for in-process background work: one registry that owns every
 * timer, so each job gets the same enabled gate, re-entry guard, logs, heartbeat
 * and shutdown. Jobs that must coordinate across processes add their own lease.
 */
export interface JobDefinition {
  /** Stable kebab-case name, used in logs and `/health/jobs`. */
  name: string;
  /** Fixed period, or a function read after each run for adaptive schedules. */
  intervalMs: number | (() => number);
  /** 0 runs once at start; a positive delay runs once after it; omit to wait one interval. */
  firstRunAfterMs?: number;
  /** Extra switch on top of `backgroundWorkersEnabled()`, such as a missing API key. */
  enabled?: () => boolean;
  /**
   * Also run in PR previews, where background workers are otherwise off. Only
   * for paper work that never signs or moves money, such as a preview cohort.
   */
  runInPreview?: boolean;
  run: () => Promise<void>;
}

export interface JobStatus {
  name: string;
  /** Whether the timer was started in this process. */
  scheduled: boolean;
  running: boolean;
  intervalMs: number;
  lastStartedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  /** Class name only; messages can carry connection strings. */
  lastError: string | null;
  lastDurationMs: number | null;
  consecutiveFailures: number;
}

function inPreview(): boolean {
  return (
    deploymentCapabilities(processDeploymentSource()).environment === 'preview'
  );
}

export type JobRunOutcome = 'ok' | 'failed' | 'disabled' | 'busy';

export class ScheduledJob {
  private timer?: NodeJS.Timeout;
  private firstRun?: NodeJS.Timeout;
  private running = false;
  private stopped = false;
  private lastStartedAt?: Date;
  private lastSuccessAt?: Date;
  private lastFailureAt?: Date;
  private lastError?: string;
  private lastDurationMs?: number;
  private consecutiveFailures = 0;

  constructor(
    private readonly definition: JobDefinition,
    private readonly logger: Logger,
  ) {}

  get name(): string {
    return this.definition.name;
  }

  enabled(): boolean {
    return (
      (backgroundWorkersEnabled() ||
        (this.definition.runInPreview === true && inPreview())) &&
      this.definition.enabled?.() !== false
    );
  }

  /** Starts the timer when the job is enabled. Returns whether it started. */
  start(): boolean {
    if (this.timer || this.firstRun) return true;
    if (!this.enabled()) {
      this.logger.log(`Job disabled: job=${this.name}`);
      return false;
    }
    this.stopped = false;
    const { intervalMs, firstRunAfterMs } = this.definition;
    if (typeof intervalMs === 'number') {
      this.timer = setInterval(() => void this.run(), intervalMs);
      this.timer.unref();
      if (firstRunAfterMs === 0) void this.run();
      else if (firstRunAfterMs !== undefined) {
        this.firstRun = setTimeout(() => {
          this.firstRun = undefined;
          void this.run();
        }, firstRunAfterMs);
        this.firstRun.unref();
      }
    } else {
      // Adaptive schedules chain timeouts, reading the next delay after each run.
      const next = (delay: number) => {
        if (this.stopped) return;
        this.timer = setTimeout(() => {
          void this.run().then(() => next(intervalMs()));
        }, delay);
        this.timer.unref();
      };
      next(firstRunAfterMs ?? intervalMs());
    }
    return true;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      clearTimeout(this.timer);
    }
    if (this.firstRun) clearTimeout(this.firstRun);
    this.timer = this.firstRun = undefined;
  }

  /**
   * One pass, guarded: skipped while disabled or while the previous pass is still
   * running. Never throws; a failure is logged and kept for the heartbeat.
   * `task` overrides the job body for this pass (tests, or a pass with arguments).
   */
  async run(
    task: () => Promise<void> = this.definition.run,
  ): Promise<JobRunOutcome> {
    if (!this.enabled()) return 'disabled';
    if (this.running) {
      this.logger.debug(`Job still running, pass skipped: job=${this.name}`);
      return 'busy';
    }
    this.running = true;
    const started = Date.now();
    this.lastStartedAt = new Date(started);
    this.logger.debug(`Job started: job=${this.name}`);
    try {
      await task();
      this.lastDurationMs = Date.now() - started;
      this.lastSuccessAt = new Date();
      this.consecutiveFailures = 0;
      this.logger.debug(
        `Job finished: job=${this.name} durationMs=${this.lastDurationMs}`,
      );
      return 'ok';
    } catch (error) {
      this.lastDurationMs = Date.now() - started;
      this.lastFailureAt = new Date();
      this.lastError = error instanceof Error ? error.name : 'NonError';
      this.consecutiveFailures += 1;
      this.logger.error(
        `Job failed: job=${this.name} durationMs=${this.lastDurationMs} error=${this.lastError} consecutiveFailures=${this.consecutiveFailures}`,
      );
      if (isReportedFailureCount(this.consecutiveFailures)) {
        reportError(error, {
          source: 'job',
          tags: {
            job: this.name,
            consecutiveFailures: this.consecutiveFailures,
          },
          fingerprint: ['job', this.name, this.lastError],
        });
      }
      return 'failed';
    } finally {
      this.running = false;
    }
  }

  status(): JobStatus {
    const { intervalMs } = this.definition;
    return {
      name: this.name,
      scheduled: Boolean(this.timer || this.firstRun),
      running: this.running,
      intervalMs: typeof intervalMs === 'number' ? intervalMs : intervalMs(),
      lastStartedAt: this.lastStartedAt?.toISOString() ?? null,
      lastSuccessAt: this.lastSuccessAt?.toISOString() ?? null,
      lastFailureAt: this.lastFailureAt?.toISOString() ?? null,
      lastError: this.lastError ?? null,
      lastDurationMs: this.lastDurationMs ?? null,
      consecutiveFailures: this.consecutiveFailures,
    };
  }
}

@Injectable()
export class ScheduledJobs implements OnModuleDestroy {
  private readonly logger = new Logger(ScheduledJobs.name);
  private readonly jobs = new Map<string, ScheduledJob>();

  /** Registers a job without starting it; call `start()` from `onModuleInit`. */
  register(definition: JobDefinition): ScheduledJob {
    // Job names are code constants; a clash is a wiring bug worth failing boot over.
    if (this.jobs.has(definition.name))
      throw new Error(`Job already registered: ${definition.name}`);
    const job = new ScheduledJob(definition, this.logger);
    this.jobs.set(definition.name, job);
    return job;
  }

  status(): JobStatus[] {
    return [...this.jobs.values()].map((job) => job.status());
  }

  onModuleDestroy(): void {
    for (const job of this.jobs.values()) job.stop();
  }
}
