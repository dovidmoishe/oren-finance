import { Inject, Injectable, Logger } from '@nestjs/common';
import { APP_ENV } from '../../config/constants';
import type { AppEnv } from '../../config/env.schema';
import {
  ERASED_VALUE,
  isSealed,
  newDataKey,
  open,
  seal,
  SealFormatError,
  sealedKeyVersion,
  SealOpenError,
  type SecretField,
  type StrategyKeyring,
  unwrapDataKey,
  wrapDataKey,
} from './envelope';
import {
  type OwnerKeyRow,
  StrategyOwnerKeyRepository,
} from './owner-keys.repository';
import {
  StrategySecretPlaintextError,
  StrategySecretUnreadableError,
} from './strategy-secrets.errors';

export type StrategySecretsConfig = Pick<
  AppEnv,
  'STRATEGY_KEYRING' | 'STRATEGY_SECRETS_REQUIRE_SEALED'
>;

/**
 * How long a retired owner key is kept before it may be destroyed.
 *
 * A writer (`createStrategy`, `addVersion`, a draft's `create`) reads the
 * active key and seals before its insert transaction opens, so a value sealed
 * with the old key can commit after a rotation, and after any check that
 * nothing uses that key. Holding the owner lock would not close that: the
 * writer has no transaction open while it seals, so there is nothing for it
 * to hold the lock in, and a store that forgot to would reopen the gap
 * unseen. Keeping the key needs nothing from writers. A write goes from
 * reading the key to committing within one request, far inside a day, and the
 * pass that finally destroys the key first re-seals whatever was written with
 * it (`StrategySecretsMaintenance.finishOwnerRotation`).
 */
export const RETIRED_KEY_GRACE_MS = 24 * 60 * 60_000;

/**
 * Seals and opens private strategy text with each owner's data key
 * (`envelope.ts`). Stores call this at their boundary: rows hold sealed text,
 * callers see plaintext. Anything that cannot be opened throws a typed error;
 * nothing falls back to ciphertext, a blank or a guess.
 */
@Injectable()
export class StrategySecrets {
  private readonly logger = new Logger(StrategySecrets.name);
  constructor(
    private readonly keys: StrategyOwnerKeyRepository,
    @Inject(APP_ENV) private readonly config: StrategySecretsConfig,
  ) {}

  private get keyring(): StrategyKeyring {
    return this.config.STRATEGY_KEYRING;
  }

  /** Seals `plaintext` for `ownerId` with their active key, creating it on first use. */
  async seal(
    ownerId: string,
    field: SecretField,
    plaintext: string,
    rowId: string,
  ): Promise<string> {
    const active = await this.activeKey(ownerId, field);
    return seal(active.key, ownerId, field, active.version, plaintext, rowId);
  }

  async sealNullable(
    ownerId: string,
    field: SecretField,
    plaintext: string | null,
    rowId: string,
  ): Promise<string | null> {
    return plaintext === null
      ? null
      : this.seal(ownerId, field, plaintext, rowId);
  }

  /**
   * The plaintext of a stored value. Legacy plaintext passes through until
   * STRATEGY_SECRETS_REQUIRE_SEALED is on; then it is refused.
   */
  async open(
    ownerId: string,
    field: SecretField,
    stored: string,
    rowId: string,
  ): Promise<string> {
    if (stored === ERASED_VALUE) this.fail(field, 'owner_erased');
    if (!isSealed(stored)) {
      if (this.config.STRATEGY_SECRETS_REQUIRE_SEALED) {
        this.logger.error({
          msg: 'plaintext strategy value refused',
          field,
        });
        throw new StrategySecretPlaintextError();
      }
      return stored;
    }
    let version: number;
    try {
      version = sealedKeyVersion(stored);
    } catch (error) {
      if (!(error instanceof SealFormatError)) throw error;
      this.fail(field, 'malformed');
    }
    const key = await this.keyVersion(ownerId, version, field);
    try {
      return open(key, ownerId, field, stored, rowId);
    } catch (error) {
      if (!(error instanceof SealOpenError)) throw error;
      this.fail(field, 'authentication_failed', version);
    }
  }

  async openNullable(
    ownerId: string,
    field: SecretField,
    stored: string | null,
    rowId: string,
  ): Promise<string | null> {
    return stored === null ? null : this.open(ownerId, field, stored, rowId);
  }

  /** The key version new values for `ownerId` are sealed with, or null before the first. */
  async activeVersion(ownerId: string): Promise<number | null> {
    return (await this.keys.active(ownerId))?.version ?? null;
  }

  /**
   * Starts a new data key for the owner. New values use it at once; existing
   * values keep opening with the retired key until
   * `StrategySecretsMaintenance.finishOwnerRotation` moves them.
   */
  async rotateOwnerKey(ownerId: string): Promise<number> {
    const kek = this.keyring.active;
    const dataKey = newDataKey();
    const row = await this.keys.rotate(ownerId, kek.id, (version) =>
      wrapDataKey(kek, ownerId, version, dataKey),
    );
    this.logger.log({
      msg: 'owner key rotated',
      version: row.version,
    });
    return row.version;
  }

  /**
   * Rewraps up to `limit` owner keys still under an older master key with the
   * active one: the master key rotation, without touching any sealed value.
   * Keys whose master key is no longer configured are counted, not changed.
   */
  async rewrapOwnerKeys(
    limit = 500,
  ): Promise<{ rewrapped: number; unreadable: number; remaining: boolean }> {
    const active = this.keyring.active;
    const rows = await this.keys.wrappedByOther(active.id, limit);
    let rewrapped = 0;
    let unreadable = 0;
    for (const row of rows) {
      const kek = this.keyring.keys.get(row.kekId);
      if (!kek) {
        unreadable++;
        this.logger.error({
          msg: 'owner key wrapped by an unconfigured master key',
          version: row.version,
          kekId: row.kekId,
        });
        continue;
      }
      let dataKey: Buffer;
      try {
        dataKey = unwrapDataKey(kek, row.ownerId, row.version, row.wrappedKey);
      } catch (error) {
        if (!(error instanceof SealOpenError)) throw error;
        unreadable++;
        this.logger.error({
          msg: 'owner key failed authentication while rewrapping',
          version: row.version,
          kekId: row.kekId,
        });
        continue;
      }
      const wrapped = wrapDataKey(active, row.ownerId, row.version, dataKey);
      if (await this.keys.rewrap(row, active.id, wrapped)) rewrapped++;
    }
    return { rewrapped, unreadable, remaining: rows.length === limit };
  }

  /**
   * Drops one retired key version, once it has been retired for
   * RETIRED_KEY_GRACE_MS. Only maintenance calls this, after nothing uses the
   * key. False when the key is too recently retired, active or already gone.
   */
  async destroyRetiredVersion(
    ownerId: string,
    version: number,
    now = new Date(),
  ): Promise<boolean> {
    return this.keys.deleteVersion(ownerId, version, graceCutoff(now));
  }

  async retiredVersions(ownerId: string): Promise<number[]> {
    return this.keys.retiredVersions(ownerId);
  }

  /** Retired versions old enough to destroy at `now`. */
  async destroyableVersions(ownerId: string, now: Date): Promise<number[]> {
    return this.keys.retiredVersions(ownerId, graceCutoff(now));
  }

  /** Whether the owner's keys were destroyed for good: nothing can be sealed for them again. */
  async isErased(ownerId: string): Promise<boolean> {
    return this.keys.erased(ownerId);
  }

  /**
   * Removes wrapped keys from this database. Pre-deletion backups still
   * require separate expiry. Account erasure goes through
   * `StrategySecretsMaintenance.eraseOwner`, which also overwrites the
   * owner's legacy plaintext; destroying keys alone leaves that readable.
   */
  async destroyOwnerKeys(ownerId: string): Promise<number> {
    const deleted = await this.keys.deleteAll(ownerId);
    this.logger.warn({ msg: 'owner keys destroyed', deleted });
    return deleted;
  }

  // Re-read the authoritative row so another worker's rotation or deletion
  // takes effect on the next operation, including in long-lived workers.
  private async activeKey(
    ownerId: string,
    field: SecretField,
  ): Promise<{ version: number; key: Buffer }> {
    let row = await this.keys.active(ownerId);
    if (!row) {
      const kek = this.keyring.active;
      row = await this.keys.createFirst(
        ownerId,
        kek.id,
        wrapDataKey(kek, ownerId, 1, newDataKey()),
      );
    }
    const key = this.unwrap(row, field);
    return { version: row.version, key };
  }

  private async keyVersion(
    ownerId: string,
    version: number,
    field: SecretField,
  ): Promise<Buffer> {
    const row = await this.keys.get(ownerId, version);
    if (!row) this.fail(field, 'owner_key_missing', version);
    const key = this.unwrap(row, field);
    return key;
  }

  private unwrap(row: OwnerKeyRow, field: SecretField): Buffer {
    const kek = this.keyring.keys.get(row.kekId);
    if (!kek) this.fail(field, 'master_key_missing', row.version);
    try {
      return unwrapDataKey(kek, row.ownerId, row.version, row.wrappedKey);
    } catch (error) {
      if (!(error instanceof SealOpenError)) throw error;
      this.fail(field, 'authentication_failed', row.version);
    }
  }

  private fail(
    field: SecretField,
    reason: StrategySecretUnreadableError['reason'],
    version?: number,
  ): never {
    this.logger.error({
      msg: 'strategy secret unreadable',
      field,
      reason,
      version,
    });
    throw new StrategySecretUnreadableError(reason);
  }
}

const graceCutoff = (now: Date) => new Date(+now - RETIRED_KEY_GRACE_MS);
