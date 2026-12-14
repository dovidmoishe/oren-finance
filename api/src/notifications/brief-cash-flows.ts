import { sql } from 'drizzle-orm';
import type { AlchemyService } from '../alchemy/alchemy.service';
import { USDC_MINT } from '../config/constants';
import type { NotificationJobs } from './jobs';
import {
  isPlainUsdcTransfer,
  walletDeltas,
  type Valuation,
} from './brief-math';

const ACCOUNT_HISTORY_LIMIT = 80;
const MAX_TRANSACTIONS = 150;

export async function briefCashFlows(
  alchemy: AlchemyService,
  jobs: NotificationJobs,
  wallet: string,
  open: { observed_at: Date | string; value: Valuation },
  close: { observed_at: Date | string; value: Valuation },
) {
  const start = new Date(open.observed_at);
  const end = new Date(close.observed_at);
  if (end <= start) return null;
  const duration = end.getTime() - start.getTime();
  if (duration < 21 * 3_600_000 || duration > 27 * 3_600_000) return null;
  const addresses = new Set([
    wallet,
    ...open.value.accounts,
    ...close.value.accounts,
  ]);
  if (addresses.size > ACCOUNT_HISTORY_LIMIT) return null;
  const deadline = Date.now() + 60_000;
  const signatures = new Set<string>();
  for (const address of addresses) {
    let before: string | undefined;
    let complete = false;
    for (let page = 0; page < 5; page++) {
      if (Date.now() > deadline) return null;
      const entries = await alchemy.getTransactionHistory(address, {
        limit: 100,
        before,
        finalized: true,
      });
      for (const entry of entries) {
        if (!entry.signature || !entry.blockTime) return null;
        if (entry.blockTime <= start) {
          complete = true;
          break;
        }
        if (entry.blockTime <= end && entry.status !== 'failed')
          signatures.add(entry.signature);
      }
      if (complete || entries.length < 100) {
        complete = true;
        break;
      }
      const cursor = entries.at(-1)?.signature;
      if (!cursor || cursor === before) return null;
      before = cursor;
    }
    if (!complete || signatures.size > MAX_TRANSACTIONS) return null;
  }
  const changes = new Map<string, bigint>();
  let netUsdc = 0n;
  for (const signature of signatures) {
    if (Date.now() > deadline) return null;
    const tx = await alchemy.getParsedTransaction(signature);
    if (!tx) return null;
    const deltas = walletDeltas(tx, wallet);
    if (!deltas) return null;
    if (!deltas.size) continue;
    const tracked = [...deltas.keys()].some(
      (mint) =>
        mint === USDC_MINT ||
        mint in open.value.lots ||
        mint in close.value.lots,
    );
    if (!tracked) continue;
    const usdc = deltas.get(USDC_MINT);
    if (
      deltas.size === 1 &&
      usdc !== undefined &&
      isPlainUsdcTransfer(tx, wallet)
    ) {
      netUsdc += usdc;
    } else {
      const [trade] = await jobs.db
        .execute(sql`select 1 from executions where wallet_address = ${wallet}
          and transaction_signature = ${signature} and type in ('stock_purchase','stock_sale','basket_purchase','limit_buy','limit_sell')
          and status = 'confirmed' limit 1`);
      const amounts = [...deltas.values()];
      if (
        !trade ||
        !amounts.some((n) => n > 0n) ||
        !amounts.some((n) => n < 0n)
      )
        return null;
    }
    for (const [mint, delta] of deltas)
      changes.set(mint, (changes.get(mint) ?? 0n) + delta);
  }
  return { changes, netUsdc };
}
