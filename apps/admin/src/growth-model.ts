import { share } from "./model";
import type { Retention, Slice, TradeCounts } from "./types";

export interface Stage {
  label: string;
  value: number;
  detail: string;
}

const count = (value: number) => value.toLocaleString("en-US");

/**
 * Agent activity in these dates, from setup to research. The API counts each
 * one on its own rather than following one group of accounts through, so an
 * account can research without setting up in the same dates: these are not
 * conversion rates and must not be divided into one.
 */
export function agentActivity(slice: Slice): Stage[] {
  return [
    {
      label: "Agent setups started",
      value: slice.setupSessions,
      detail: `${count(slice.setupEvents)} setup events`,
    },
    {
      label: "Accounts connected",
      value: slice.connectedAccounts,
      detail: `${count(slice.connections)} connections`,
    },
    {
      label: "Accounts asking about stocks",
      value: slice.mcpStockContext.accounts,
      detail: `${count(slice.mcpStockContext.calls)} stock lookups`,
    },
    {
      label: "Accounts researching",
      value: slice.mcpResearchActivation.accounts,
      detail: `${count(slice.mcpResearchActivation.calls)} research calls`,
    },
  ];
}

/** Setups that ended without a working connection, largest first, zeros left out. */
export function lostConnections(slice: Slice) {
  return (
    [
      ["refused", slice.oauthRefused],
      ["failed", slice.oauthFailed],
      ["expired", slice.oauthExpired],
      ["revoked later", slice.revokedGrants],
    ] as const
  )
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1]);
}

/** Accounts that came back, as a share of those eligible, or null when unmeasured. */
export function returnRate(value: Retention) {
  if (value.status === "unavailable" || value.value == null) return null;
  return share(value.retained ?? value.value, value.denominator ?? 0);
}

/** Agent trade intents across both lanes, and how many of those prepared were confirmed. */
export function tradeTotals(trades: TradeCounts) {
  const prepared = trades.preparations.browser + trades.preparations.delegated;
  const confirmed = trades.confirmed.browser + trades.confirmed.delegated;
  return { prepared, confirmed, confirmRate: share(confirmed, prepared) };
}
