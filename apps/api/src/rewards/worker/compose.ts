import { PrivyClient } from '@privy-io/node';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { createSolanaConnection } from '../../alchemy/solana-connection';
import { PrivyWalletAuth } from '../../auth/privy-wallet-auth';
import { InvalidEnvError } from '../../config/env-fields';
import type {
  RewardsWorkerEnv,
  TreasurySettings,
} from '../../config/rewards-worker-env';
import * as schema from '../../database/schema';
import { JupiterGateway } from '../../execution/jupiter/jupiter-gateway';
import { JupiterClient } from '../../execution/jupiter/jupiter.client';
import { SenviokEmailService } from '../../senviok/senviok.service';
import type { OperatorAlert } from './payout-processor';
import { RewardsWorkerRepository } from './rewards-worker.repository';
import { Treasury } from './treasury';

/** The worker's own database login; never the API's. */
export function openRewardsDatabase(env: RewardsWorkerEnv) {
  const client = postgres(env.REWARDS_DATABASE_URL, { max: 3 });
  const repository = new RewardsWorkerRepository(drizzle(client, { schema }));
  return { repository, close: () => client.end({ timeout: 5 }) };
}

export function createTreasury(settings: TreasurySettings): Treasury {
  // The worker allows itself one Jupiter request per second.
  const jupiter = new JupiterClient(
    { JUPITER_API_URL: settings.jupiterApiUrl },
    new JupiterGateway({
      JUPITER_API_KEY: settings.jupiterApiKey,
      JUPITER_MAX_RPS: 1,
    }),
  );
  return new Treasury(
    settings,
    createSolanaConnection({
      ALCHEMY_API_KEY: settings.alchemyApiKey,
      SOLANA_NETWORK: settings.solanaNetwork,
    }),
    new PrivyClient({
      appId: settings.treasuryAppId,
      appSecret: settings.treasuryAppSecret,
    }),
    new PrivyWalletAuth(settings.privyAppId, settings.privyAppSecret),
    jupiter,
  );
}

/** Emails the operator. Fails at boot without a recipient and a configured sender. */
export function createOperatorAlert(env: RewardsWorkerEnv): OperatorAlert {
  const to = env.REWARDS_ALERT_EMAIL;
  if (!to || !env.SENVIOK_API_KEY || !env.SENVIOK_FROM)
    throw new InvalidEnvError(
      'Reward alerts need REWARDS_ALERT_EMAIL, SENVIOK_API_KEY and SENVIOK_FROM',
    );
  const email = new SenviokEmailService({
    SENVIOK_API_KEY: env.SENVIOK_API_KEY,
    SENVIOK_FROM: env.SENVIOK_FROM,
  });
  return async (text) => {
    await email.sendEmail({
      to,
      subject: 'Oren weekly reward needs attention',
      text,
    });
  };
}
