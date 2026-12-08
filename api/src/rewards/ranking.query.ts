import { sql, type SQL } from 'drizzle-orm';
import { WEEK_MS } from './ranking';

/**
 * Ranks every account's finalized fills of `mints` in the week. Used only by
 * the rewards repositories. An account owns a fill only when exactly one
 * piece of evidence names it: the execution's signed-in account, a reviewed
 * approval or a delegated trade intent.
 */
export function rankingQuery(
  week: Date,
  mints: readonly string[],
  owner?: string,
): SQL {
  const start = week.toISOString();
  const end = new Date(week.getTime() + WEEK_MS).toISOString();
  return sql`
    with attributed as (
      select f.*, coalesce(f.order_key, f.execution_id::text) as order_id, proof.owner
      from trade_fills f left join executions e on e.id=f.execution_id and e.wallet_address=f.wallet_address
      cross join lateral (
        select case when count(distinct evidence.id)=1 then min(evidence.id) end as owner
        from (
          select e.reward_user_id as id
          union all select a.user_id from trade_approvals a
            where a.execution_id=e.id and a.wallet=f.wallet_address and a.kind in ('swap','limit')
          union all select i.user_id from mcp_delegated_executions d join mcp_trade_intents i on i.id=d.intent_id
            where d.chain_signature=f.transaction_signature and i.wallet=f.wallet_address
        ) evidence
      ) proof
      where f.block_time>=${start} and f.block_time<${end} and f.token_mint=any(string_to_array(${mints.join(',')}, ','))
        and (${owner ?? null}::text is null or proof.owner=${owner ?? null})
    ), orders as (
      select owner,token_mint,order_id,side,sum(stock_amount) qty,max(block_time) filled_at
      from attributed group by owner,token_mint,order_id,side
    ), consecutive as (
      select *,lag(side) over seq previous_side,lag(qty) over seq previous_qty,
        lag(filled_at) over seq previous_fill from orders
      window seq as (partition by owner,token_mint order by filled_at,order_id)
    ), reversals as (
      select distinct owner from consecutive where previous_side<>side
        and filled_at<=previous_fill+interval '5 minutes' and qty between previous_qty*0.9 and previous_qty/0.9
    ), shared as (
      select wallet_address from attributed group by wallet_address having count(distinct owner)>1
    ), variants as (
      select owner,asset_id,token_mint,min(ticker) ticker,
        sum(case when side='buy' then usd_notional else 0 end) buys, sum(usd_notional) turnover
      from attributed group by owner,asset_id,token_mint
    ), assets as (
      select *,sum(buys) over (partition by owner,asset_id) asset_buys,
        sum(turnover) over (partition by owner,asset_id) asset_turnover from variants
    ), preferred as (
      select distinct on (owner) * from assets order by owner,asset_buys desc,
        case when asset_buys=0 then asset_turnover end desc,asset_id,buys desc,
        case when buys=0 then turnover end desc,token_mint
    ), accounts as (
      select owner, sum(usd_notional) volume, count(distinct order_id)::int trades, min(block_time) first_fill,
        (array_agg(wallet_address order by block_time, id))[1] wallet,
        array_agg(id::text order by block_time,id) fills,
        bool_or(wallet_address in(select wallet_address from shared)) shared_wallet,
        (bool_or(side='buy') and bool_or(side='sell')) buy_and_sell
      from attributed group by owner
    )
    select a.owner, a.wallet, p.token_mint mint, p.ticker, a.volume::text volume, a.trades, a.fills,a.shared_wallet,a.buy_and_sell,(rv.owner is not null) rapid_reversal,
      case when r.reviewed_mint=p.token_mint or r.eligible=false then r.eligible
        when c.valid_until>now() and not a.shared_wallet and rv.owner is null then true end as eligible,
      coalesce(r.reason,c.evidence) as review_reason
    from accounts a join preferred p on p.owner is not distinct from a.owner
    left join reversals rv on rv.owner=a.owner
    left join reward_reviews r on r.week=${start} and r.user_id=a.owner
    left join reward_clearances c on c.user_id=a.owner and c.mint=p.token_mint
    order by a.volume desc,a.trades desc,a.first_fill,a.owner collate "C"
  `;
}
