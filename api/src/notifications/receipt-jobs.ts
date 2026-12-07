import { sql } from 'drizzle-orm';
import type { SolanaNetwork } from '../config/env.schema';
import type { Database } from '../database/database.provider';
import type { VerifiedTradeFill } from '../../types/volume';
import { insertJob } from './jobs';
import type { ReceiptEmailFacts } from './receipt-email';

/** A drizzle transaction, so receipts commit or roll back with the fill. */
type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Queues a receipt-email job for each account that turned receipts on and
 * owns the trade's wallet. Runs inside the transaction that records the fill,
 * so a receipt never goes out for a trade that did not confirm. Delivery
 * checks the opt-in again.
 */
export async function queueTradeReceipts(
  tx: Transaction,
  fill: VerifiedTradeFill,
  network: SolanaNetwork,
): Promise<void> {
  const owners = await tx.execute<{
    user_id: string;
    time_zone: string;
  }>(sql`select user_id, time_zone from user_preferences
    where trade_receipts and ${fill.walletAddress} = any(receipt_wallets)`);
  for (const owner of owners) {
    const facts: ReceiptEmailFacts = {
      executionId: fill.executionId,
      wallet: fill.walletAddress,
      ticker: fill.ticker,
      side: fill.side,
      stockAmount: String(fill.stockAmount),
      usdNotional: String(fill.usdNotional),
      executionPriceUsd: String(fill.executionPriceUsd),
      tokenMint: fill.tokenMint,
      transactionSignature: fill.transactionSignature,
      blockTime: fill.blockTime.toISOString(),
      timeZone: owner.time_zone,
      network,
    };
    await tx.execute(
      insertJob(
        owner.user_id,
        'receipt-email',
        `receipt-${owner.user_id}-${fill.transactionSignature}-${fill.fillIndex}`,
        facts,
      ),
    );
  }
}
