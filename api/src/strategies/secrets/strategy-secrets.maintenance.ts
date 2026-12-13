import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ERASED_VALUE, type SecretField } from './envelope';
import {
  SECRET_FIELDS,
  SealedFieldsRepository,
  type StoredField,
} from './sealed-fields.repository';
import { StrategySecretUnreadableError } from './strategy-secrets.errors';
import { StrategySecrets } from './strategy-secrets.service';

export interface SealReport {
  /** Values sealed (or re-sealed) by this pass. */
  sealed: number;
  /** Values left alone because they could not be read, sealed or matched to their hash. */
  skipped: number;
  /** Plaintext of erased owners overwritten, so it can no longer be read. */
  erased: number;
  /** True when a batch was full, so another pass may find more. */
  more: boolean;
}

export type RotationReport = SealReport & {
  /** The owner's active key version; null when they have no key. */
  version: number | null;
  destroyed: number[];
};

const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

const emptyReport = (): SealReport => ({
  sealed: 0,
  skipped: 0,
  erased: 0,
  more: false,
});

/**
 * The sealing jobs, each idempotent and safe to repeat or run beside live
 * traffic (every write is compare-and-swap on the value it read):
 * - `sealLegacy` seals private values written before encryption shipped.
 * - `rotateOwner` starts a new owner key and re-seals the owner's values with
 *   it; `finishOwnerRotation`, run after the grace period, re-seals stragglers
 *   and destroys retired keys nothing uses any more.
 * - `eraseOwner` destroys an owner's keys and overwrites their plaintext.
 * - Master key rotation is `StrategySecrets.rewrapOwnerKeys`.
 */
@Injectable()
export class StrategySecretsMaintenance {
  private readonly logger = new Logger(StrategySecretsMaintenance.name);

  constructor(
    private readonly secrets: StrategySecrets,
    private readonly fields: SealedFieldsRepository,
  ) {}

  /**
   * Seals up to `batch` plaintext values per field. Repeat until `more` is
   * false. One value that cannot be sealed is skipped, not fatal: the rows
   * after it still get sealed. An erased owner's plaintext can never be
   * sealed (they have no key and may not get one), so it is overwritten.
   */
  async sealLegacy(batch = 200): Promise<SealReport> {
    const report = emptyReport();
    const erased = new Map<string, boolean>();
    for (const field of SECRET_FIELDS) {
      // Bound writes per field, but advance past skipped rows even if a
      // whole page fails. A new pass retries them after key recovery.
      const target = report.sealed + report.erased + batch;
      let afterId: string | undefined;
      while (report.sealed + report.erased < target) {
        const rows = await this.fields.plaintext(
          field,
          batch,
          undefined,
          afterId,
        );
        for (const row of rows) {
          await this.sealOrOverwrite(field, row, erased, report);
          if (report.sealed + report.erased === target) {
            report.more = true;
            break;
          }
        }
        if (rows.length < batch) break;
        afterId = rows[rows.length - 1].id;
      }
    }
    this.logger.log({ msg: 'legacy strategy values sealed', ...report });
    return report;
  }

  /**
   * Rotates the owner's data key and re-seals everything they own with it.
   * The key just retired is kept (`RETIRED_KEY_GRACE_MS`): a write that read
   * it a moment before the rotation may commit after this returns. Run
   * `finishOwnerRotation` after the grace period to destroy it.
   */
  async rotateOwner(
    ownerId: string,
    batch = 200,
    now = new Date(),
  ): Promise<RotationReport> {
    await this.secrets.rotateOwnerKey(ownerId);
    return this.finishOwnerRotation(ownerId, batch, now);
  }

  /**
   * Re-seals the owner's values still under an older key, then destroys the
   * retired keys that are past the grace period and that no value uses.
   * Repeat while `more` is true or a retired key remains.
   */
  async finishOwnerRotation(
    ownerId: string,
    batch = 200,
    now = new Date(),
  ): Promise<RotationReport> {
    const report = emptyReport();
    const version = await this.secrets.activeVersion(ownerId);
    if (version === null) return { ...report, version, destroyed: [] };
    for (const field of SECRET_FIELDS)
      await this.resealField(field, ownerId, version, batch, report);
    const destroyed: number[] = [];
    if (report.skipped === 0)
      for (const retired of await this.secrets.destroyableVersions(
        ownerId,
        now,
      )) {
        if (await this.fields.usesVersion(ownerId, retired)) continue;
        if (await this.secrets.destroyRetiredVersion(ownerId, retired, now))
          destroyed.push(retired);
      }
    this.logger.log({
      msg: 'owner strategy values re-sealed',
      version,
      destroyed,
      ...report,
    });
    return { ...report, version, destroyed };
  }

  /**
   * Erases an owner's private strategy text. Destroying their keys makes
   * every sealed value unreadable; what is still stored as legacy plaintext
   * has no key to lose, so it is overwritten here, before this returns. Rows
   * this misses (a full batch that stops shrinking, or plaintext an old
   * build writes later) are overwritten by the next `sealLegacy`.
   */
  async eraseOwner(
    ownerId: string,
    batch = 200,
  ): Promise<{ keys: number; erased: number }> {
    const keys = await this.secrets.destroyOwnerKeys(ownerId);
    const report = emptyReport();
    for (const field of SECRET_FIELDS)
      for (;;) {
        const rows = await this.fields.plaintext(field, batch, ownerId);
        const before = report.erased;
        for (const row of rows) await this.overwrite(field, row, report);
        if (rows.length < batch || report.erased === before) break;
      }
    this.logger.warn({
      msg: 'owner strategy text erased',
      keys,
      erased: report.erased,
    });
    return { keys, erased: report.erased };
  }

  /** Moves one field's values under older keys to `version`, batch by batch. */
  private async resealField(
    field: SecretField,
    ownerId: string,
    version: number,
    batch: number,
    report: SealReport,
  ) {
    for (;;) {
      const rows = await this.fields.sealedOutside(
        field,
        ownerId,
        version,
        batch,
      );
      let progressed = false;
      for (const row of rows) {
        const plain = await this.openOrSkip(field, row, report);
        if (plain !== null && (await this.reseal(field, row, plain, report)))
          progressed = true;
      }
      if (rows.length < batch || !progressed) {
        if (rows.length === batch) report.more = true;
        return;
      }
    }
  }

  private async sealOrOverwrite(
    field: SecretField,
    row: StoredField,
    erased: Map<string, boolean>,
    report: SealReport,
  ) {
    let gone = erased.get(row.ownerId);
    if (gone === undefined) {
      gone = await this.secrets.isErased(row.ownerId);
      erased.set(row.ownerId, gone);
    }
    if (gone) return this.overwrite(field, row, report);
    try {
      await this.reseal(field, row, row.value, report);
    } catch (error) {
      // The owner was erased since the check above, or their key cannot be
      // unwrapped. The next pass overwrites or retries this row.
      if (!(error instanceof StrategySecretUnreadableError)) throw error;
      report.skipped++;
      this.logger.error({
        msg: 'legacy strategy value not sealed',
        field,
        id: row.id,
        reason: error.reason,
      });
    }
  }

  private async overwrite(
    field: SecretField,
    row: StoredField,
    report: SealReport,
  ) {
    if (await this.fields.replace(field, row.id, row.value, ERASED_VALUE))
      report.erased++;
  }

  private async openOrSkip(
    field: SecretField,
    row: StoredField,
    report: SealReport,
  ): Promise<string | null> {
    try {
      return await this.secrets.open(row.ownerId, field, row.value, row.id);
    } catch (error) {
      report.skipped++;
      this.logger.error({
        msg: 'strategy value left sealed with its old key',
        field,
        id: row.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
      return null;
    }
  }

  private async reseal(
    field: SecretField,
    row: StoredField,
    plaintext: string,
    report: SealReport,
  ): Promise<boolean> {
    // Code is checked against its recorded hash, so a version never ends up
    // sealing different code than it was gated with.
    if (row.sha256 !== null && sha256(plaintext) !== row.sha256) {
      report.skipped++;
      this.logger.error({
        msg: 'strategy code does not match its hash; not sealed',
        field,
        id: row.id,
      });
      return false;
    }
    const sealed = await this.secrets.seal(
      row.ownerId,
      field,
      plaintext,
      row.id,
    );
    if (await this.fields.replace(field, row.id, row.value, sealed)) {
      report.sealed++;
      return true;
    }
    return false;
  }
}
