import { AuthorHistoryRepository } from './secrets/author-history.repository';
import { Logger } from '@nestjs/common';
import { loadAppEnv } from '../config/env.schema';
import { DatabaseService } from '../database/database.provider';
import { StrategySecrets, StrategySecretsMaintenance } from './secrets';
import { StrategyOwnerKeyRepository } from './secrets/owner-keys.repository';
import {
  SECRET_FIELDS,
  SealedFieldsRepository,
} from './secrets/sealed-fields.repository';
import { parseKeyring } from './secrets/envelope';
import { DEVELOPMENT_STRATEGY_KEYS } from '../config/env/strategy-secrets.env';

const log = new Logger('StrategyPrivacy');

/** Operate on one bounded batch. Never start the API, paper workers or model clients. */
async function run() {
  const command = process.argv[2] ?? 'check';
  if (
    !['check', 'seal', 'rewrap', 'redact-author-history'].includes(command) ||
    process.argv.length > 3
  ) {
    log.error({ msg: 'Expected check, seal, rewrap or redact-author-history' });
    process.exitCode = 2;
    return;
  }
  const env = loadAppEnv();
  const development = parseKeyring(DEVELOPMENT_STRATEGY_KEYS, undefined);
  if (env.STRATEGY_KEYRING.active.key.equals(development.active.key)) {
    log.error({ msg: 'Configure a private strategy key before maintenance' });
    process.exitCode = 2;
    return;
  }
  const database = new DatabaseService(env);
  try {
    if (command === 'redact-author-history') {
      const count = await new AuthorHistoryRepository(
        database.db,
      ).redactBatch();
      log.log({ msg: 'Legacy author transcripts redacted', count });
      if (count === 100) process.exitCode = 1;
      return;
    }
    const fields = new SealedFieldsRepository(database.db);
    const secrets = new StrategySecrets(
      new StrategyOwnerKeyRepository(database.db),
      env,
    );
    if (command === 'rewrap') {
      const report = await secrets.rewrapOwnerKeys();
      log.log({ msg: 'Strategy key rewrap completed', ...report });
      if (report.remaining || report.unreadable) process.exitCode = 1;
      return;
    }
    if (command === 'seal') {
      const report = await new StrategySecretsMaintenance(
        secrets,
        fields,
      ).sealLegacy();
      if (report.skipped) process.exitCode = 1;
    }
    for (const field of SECRET_FIELDS) {
      const remaining = (await fields.plaintext(field, 1)).length > 0;
      log.log({ msg: 'Strategy plaintext check', field, remaining });
      if (remaining) process.exitCode = 1;
    }
  } finally {
    await database.onModuleDestroy();
  }
}

void run().catch((error: unknown) => {
  log.error({
    msg: 'Strategy privacy maintenance failed',
    error: error instanceof Error ? error.name : 'unknown',
  });
  process.exitCode = 2;
});
