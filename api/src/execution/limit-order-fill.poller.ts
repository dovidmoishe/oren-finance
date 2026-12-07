import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { VolumeRepository } from '../analytics/volume.repository';
import {
  ScheduledJobs,
  type JobRunOutcome,
  type ScheduledJob,
} from '../common/jobs/scheduled-jobs';
import { ExecutionRepository } from './execution.repository';
import { JupiterTriggerClient } from './jupiter/jupiter-trigger.client';
import type { JupiterTriggerOrderRaw } from './jupiter/jupiter-trigger.types';
import { LimitOrderRepository } from './limit-order.repository';

@Injectable()
export class LimitOrderFillPoller implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LimitOrderFillPoller.name);
  private readonly job: ScheduledJob;

  constructor(
    private readonly orders: LimitOrderRepository,
    private readonly executions: ExecutionRepository,
    private readonly trigger: JupiterTriggerClient,
    private readonly volume: VolumeRepository,
    jobs: ScheduledJobs,
  ) {
    this.job = jobs.register({
      name: 'limit-order-fills',
      intervalMs: 30_000,
      run: () => this.poll(),
    });
  }

  onModuleInit() {
    this.job.start();
  }

  onModuleDestroy() {
    this.job.stop();
  }

  tick(): Promise<JobRunOutcome> {
    return this.job.run();
  }

  private async poll(): Promise<void> {
    try {
      const open = await this.orders.listAllOpen();
      const wallets = [...new Set(open.map((order) => order.walletAddress))];
      for (const wallet of wallets) {
        const history = await this.trigger.getTriggerOrders({
          user: wallet,
          orderStatus: 'history',
          // Never compete with user quotes/swaps for the shared Jupiter budget.
          lane: 'background',
        });
        for (const remote of history.orders ?? []) {
          const local = open.find(
            (order) => order.orderKey === remote.orderKey,
          );
          if (!local?.openSignature) continue;
          const execution = await this.executions.findBySignature(
            local.openSignature,
          );
          if (!execution) continue;
          const signatures = fillSignatures(remote);
          for (const signature of signatures) {
            await this.volume.enqueueLimitFill({
              executionId: execution.id,
              orderKey: local.orderKey,
              transactionSignature: signature,
            });
          }
          const closed = closedStatus(remote.status);
          if (!closed) continue;
          const moved = await this.orders.updateStatus(
            local.orderKey,
            { status: closed, closeSignature: remote.closeTx ?? undefined },
            local.walletAddress,
          );
          // Already closed by a confirm or an earlier poll: nothing to move.
          if (!moved)
            this.logger.debug(
              `Limit order already closed: orderKey=${local.orderKey} remote=${closed}`,
            );
        }
      }
    } catch (error) {
      this.logger.warn(
        `Limit fill poll failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }
}

/** Jupiter's history status as the local terminal state, if it is one. */
export function closedStatus(
  status: string,
): 'filled' | 'cancelled' | 'expired' | undefined {
  const normalized = status.toLowerCase();
  if (normalized.includes('filled')) return 'filled';
  if (normalized.includes('cancel')) return 'cancelled';
  if (normalized.includes('expire')) return 'expired';
  return undefined;
}

export function fillSignatures(order: JupiterTriggerOrderRaw): string[] {
  const found = new Set<string>();
  for (const trade of order.trades ?? []) {
    if (!trade || typeof trade !== 'object') continue;
    const row = trade as Record<string, unknown>;
    for (const key of ['signature', 'transactionSignature', 'txId', 'tx']) {
      const value = row[key];
      if (typeof value === 'string' && value.length >= 32) found.add(value);
    }
  }
  if (
    !found.size &&
    order.status.toLowerCase().includes('filled') &&
    order.closeTx
  ) {
    found.add(order.closeTx);
  }
  return [...found];
}
