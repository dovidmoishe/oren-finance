import { ServiceUnavailableException } from '@nestjs/common';

/** Why a private value could not be read. Safe to log; never includes key or value bytes. */
export type UnreadableReason =
  | 'owner_erased'
  | 'owner_key_missing'
  | 'master_key_missing'
  | 'authentication_failed'
  | 'malformed';

/**
 * A sealed strategy value could not be opened. Reads fail rather than return
 * ciphertext, a blank or another owner's text.
 */
export class StrategySecretUnreadableError extends ServiceUnavailableException {
  constructor(readonly reason: UnreadableReason) {
    super('Oren could not read this strategy right now.');
    this.name = 'StrategySecretUnreadableError';
  }
}

/**
 * Private strategy text is still stored as plaintext while
 * STRATEGY_SECRETS_REQUIRE_SEALED is on. Run the legacy sealing job.
 */
export class StrategySecretPlaintextError extends ServiceUnavailableException {
  constructor() {
    super('Oren could not read this strategy right now.');
    this.name = 'StrategySecretPlaintextError';
  }
}
