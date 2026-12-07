import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import {
  APPROVAL_CONFIRMED_HOOK,
  type ApprovalConfirmedHook,
} from '../execution/approval-confirmed.hook';
import type { ApprovalRow } from '../execution/approval.repository';

/** Gloam's number for Solana mainnet in partner records (Relay's chain id). */
export const GLOAM_SOLANA_MAINNET_CHAIN_ID = 792703809;

/**
 * Reports a confirmed private balance add to Gloam's partner API so it counts
 * to Oren's partner account. Relayed payments and cash outs are counted by the
 * relay itself (the forwarder adds the key); adds are sent by our own wallet
 * flow, so they are reported here once they land.
 */
@Injectable()
export class GloamPartnerReporter {
  private readonly logger = new Logger(GloamPartnerReporter.name);

  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  /** Never throws: an add that is not counted is still an add. */
  async reportConfirmed(row: ApprovalRow): Promise<void> {
    const key = this.env.GLOAM_PARTNER_API_KEY;
    if (row.kind !== 'private_add' || !key || !row.signature) return;
    try {
      const res = await fetch(
        `${this.env.GLOAM_SOLANA_BASE_URL}/api/v1/deposits`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${key}`,
          },
          body: JSON.stringify({
            chainId: GLOAM_SOLANA_MAINNET_CHAIN_ID,
            txHash: row.signature,
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        },
      );
      // A non-JSON answer is reported below as an uncounted add.
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: { code?: string };
      } | null;
      if (json?.ok !== true)
        this.logger.warn(
          `Gloam did not count add ${row.id}: ${json?.error?.code ?? res.status}`,
        );
    } catch (error) {
      // Partner reporting is best-effort; the add itself already happened.
      this.logger.warn(
        `Gloam did not answer for add ${row.id}: error=${error instanceof Error ? error.name : 'Error'}`,
      );
    }
  }
}

/** Global so the approval service can follow up without importing this module. */
@Global()
@Module({
  providers: [
    GloamPartnerReporter,
    {
      provide: APPROVAL_CONFIRMED_HOOK,
      inject: [GloamPartnerReporter],
      useFactory:
        (reporter: GloamPartnerReporter): ApprovalConfirmedHook =>
        (row) =>
          reporter.reportConfirmed(row),
    },
  ],
  exports: [APPROVAL_CONFIRMED_HOOK],
})
export class GloamPartnerModule {}
