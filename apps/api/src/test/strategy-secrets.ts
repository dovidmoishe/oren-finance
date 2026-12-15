import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { DEVELOPMENT_STRATEGY_KEYS } from '../config/env/strategy-secrets.env';
import type { Database } from '../database/database.provider';
import { parseKeyring } from '../strategies/secrets/envelope';
import { StrategyOwnerKeyRepository } from '../strategies/secrets/owner-keys.repository';
import {
  type StrategySecretsConfig,
  StrategySecrets,
} from '../strategies/secrets/strategy-secrets.service';

/**
 * Strategy secrets for an integration test's isolated schema: applies the
 * owner-keys migration (0062, idempotent) to `db` and seals with the public
 * development keyring unless `config` says otherwise.
 */
export async function testStrategySecrets(
  db: Database,
  config: Partial<StrategySecretsConfig> = {},
): Promise<StrategySecrets> {
  const migration = readFileSync(
    resolve(__dirname, '../../lib/db/migrations/0062_strategy_secrets.sql'),
    'utf8',
  );
  for (const statement of migration.split('--> statement-breakpoint'))
    await db.execute(sql.raw(statement));
  return new StrategySecrets(new StrategyOwnerKeyRepository(db), {
    STRATEGY_KEYRING: parseKeyring(DEVELOPMENT_STRATEGY_KEYS, undefined),
    STRATEGY_SECRETS_REQUIRE_SEALED: false,
    ...config,
  });
}
