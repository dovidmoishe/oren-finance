import { SealedFieldsRepository } from './sealed-fields.repository';
import { StrategyOwnerKeyRepository } from './owner-keys.repository';
import { StrategySecretsMaintenance } from './strategy-secrets.maintenance';
import { StrategySecrets } from './strategy-secrets.service';

export { StrategySecrets } from './strategy-secrets.service';
export { StrategySecretsMaintenance } from './strategy-secrets.maintenance';
export * from './strategy-secrets.errors';

/** Register in the strategies module (needs DRIZZLE and APP_ENV). */
export const STRATEGY_SECRETS_PROVIDERS = [
  StrategyOwnerKeyRepository,
  SealedFieldsRepository,
  StrategySecrets,
  StrategySecretsMaintenance,
];
