import 'reflect-metadata';
import { ConsoleLogger, Logger } from '@nestjs/common';
import { ScheduledJob } from '../common/jobs/scheduled-jobs';
import { loadDotenv } from '../config/env/source';
import {
  campaignSettings,
  treasurySettings,
  validateRewardsWorkerEnv,
  type RewardsWorkerEnv,
} from '../config/rewards-worker-env';
import { RewardsOperatorError } from './worker/rewards-worker.repository';
import { RewardPayoutError } from './payout.errors';
import { PayoutProcessor } from './worker/payout-processor';
import { runRewardsCommand } from './worker/rewards-cli';
import {
  createOperatorAlert,
  createTreasury,
  openRewardsDatabase,
} from './worker/compose';
import { RewardsSettlement } from './worker/settlement';
import { InvalidEnvError } from '../config/env-fields';

/**
 * The weekly rewards process: `worker` settles weeks and pays claims; every
 * other command is an operator CLI (see infra/growth/weekly-rewards.md).
 * Runs with a worker-only environment, never the API's.
 */
async function main() {
  const env = validateRewardsWorkerEnv(loadDotenv());
  const [command, ...args] = process.argv.slice(2);
  if (command === 'worker') return runWorker(env);
  Logger.overrideLogger(['warn', 'error']);
  const database = openRewardsDatabase(env);
  try {
    await runRewardsCommand(
      {
        env,
        repository: database.repository,
        treasury: () => createTreasury(treasurySettings(env)),
        // Command output is the CLI's result, so it goes to stdout as JSON.
        print: (value) =>
          process.stdout.write(`${JSON.stringify(value, null, 2)}\n`),
      },
      command,
      args,
    );
  } finally {
    await database.close();
  }
}

function runWorker(env: RewardsWorkerEnv) {
  Logger.overrideLogger(new ConsoleLogger({ json: true, colors: false }));
  const logger = new Logger('RewardsWorker');
  if (!env.WEEKLY_REWARDS_ENABLED) {
    logger.log('Weekly rewards are off; worker idle');
    return;
  }
  // Settings are checked before anything connects, so a bad config fails at boot.
  const campaign = campaignSettings(env);
  const payouts = env.REWARDS_PAYOUTS_ENABLED
    ? {
        treasury: createTreasury(treasurySettings(env)),
        alert: createOperatorAlert(env),
      }
    : null;
  const database = openRewardsDatabase(env);
  const settlement = new RewardsSettlement(database.repository, campaign);
  const jobs = [
    new ScheduledJob(
      {
        name: 'rewards-settlement',
        intervalMs: 60_000,
        firstRunAfterMs: 0,
        run: () => settlement.run(),
      },
      new Logger('RewardsSettlement'),
    ),
  ];
  if (payouts) {
    const processor = new PayoutProcessor(
      database.repository,
      payouts.treasury,
      payouts.alert,
    );
    jobs.push(
      new ScheduledJob(
        {
          name: 'rewards-payouts',
          intervalMs: 5_000,
          firstRunAfterMs: 0,
          run: async () => {
            await processor.processNext();
          },
        },
        new Logger('RewardsPayouts'),
      ),
    );
  }
  const started = jobs.filter((job) => job.start());
  if (!started.length) {
    logger.log('Background workers are off in this deployment; worker idle');
    void database.close();
    return;
  }
  // Job timers are unref'd; this keeps the process up until a stop signal.
  const keepAlive = setInterval(() => undefined, 60_000);
  const stop = () => {
    clearInterval(keepAlive);
    for (const job of jobs) job.stop();
    void database.close();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  logger.log(
    `Rewards worker started: payouts=${payouts ? 'on' : 'off'} mints=${campaign.mints.length}`,
  );
}

void main().catch((error: unknown) => {
  // Our own errors carry operator-facing messages; others may embed credentials.
  const known =
    error instanceof RewardsOperatorError ||
    error instanceof InvalidEnvError ||
    error instanceof RewardPayoutError;
  process.stderr.write(
    `${known ? `${error.name}: ${error.message}` : `Rewards operation failed: ${error instanceof Error ? error.name : 'Error'}`}\n`,
  );
  process.exitCode = 1;
});
