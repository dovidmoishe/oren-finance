import type postgres from 'postgres';
import { type Award, Shortfall, type Treasury } from './treasury';

export async function processPayout(
  db: postgres.Sql,
  treasury: Pick<Treasury, 'prepare' | 'reconcile'>,
  alert: (message: string) => Promise<void>,
) {
  // The row lock covers signing OR submission. Signed bytes are committed in a separate tick before any broadcast.
  return db.begin(async (tx) => {
    const [a] = await tx<
      (Award & { alerted_issue: string | null })[]
    >`select a.*,w.mints allowed from reward_awards a join reward_weeks w on w.starts_at=a.week
      where a.claimed_at is not null and a.paid_at is null and w.settled_at is not null and not w.paused
      and (a.last_checked is null or a.last_checked<now()-interval '10 seconds')
      order by a.last_checked nulls first,a.claimed_at limit 1 for update of a skip locked`;
    if (!a) return;
    await tx`update reward_awards set last_checked=now() where id=${a.id}`;
    try {
      if (!a.signature) {
        const signed = await treasury.prepare(a);
        await tx`update reward_awards set signed_tx=${signed.bytes},signature=${signed.signature},raw_amount=${signed.amount},
         decimals=${signed.decimals},expiry_height=${signed.height},prepared_slot=${signed.slot},issue=null,alerted_issue=null
         where id=${a.id}`;
      } else {
        const outcome = await treasury.reconcile(a);
        if (outcome === 'pending') return;
        if (outcome.state === 'paid')
          await tx`update reward_awards set paid_at=now(),network_fee_lamports=network_fee_lamports+${outcome.fee},rent_lamports=${outcome.rent},issue=null where id=${a.id}`;
        if (outcome.state === 'retry')
          await tx`update reward_awards set network_fee_lamports=network_fee_lamports+${outcome.fee},attempts=attempts||jsonb_build_array(signature),signature=null,signed_tx=null where id=${a.id}`;
      }
    } catch (error) {
      const issue =
        error instanceof Shortfall
          ? error.message
          : 'Payout pending verification';
      await tx`update reward_awards set issue=${issue} where id=${a.id}`;
      const alertKey =
        error instanceof Shortfall ? 'funding:' + error.asset : 'verification';
      if (a.alerted_issue !== alertKey) {
        try {
          await alert('Weekly reward ' + a.id + ' — ' + issue);
        } catch {
          // Preserve this attempt and let other claims run while email is unavailable.
          console.warn('Reward operator alert could not be delivered', a.id);
          return;
        }
        await tx`update reward_awards set alerted_issue=${alertKey} where id=${a.id}`;
      }
    }
  });
}
