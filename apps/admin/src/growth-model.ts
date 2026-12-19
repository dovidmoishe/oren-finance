import { share } from "./model";
import type { Retention, Slice, TradeCounts } from "./types";

export interface Stage {
  label: string;
  value: number;
  detail: string;
  /** Share of the step before it, or null for the first step or an empty one. */
  fromPrevious: number | null;
}

const count = (value: number) => value.toLocaleString("en-US");

/** The agent funnel in order, each step measured against the one before it. */
export function funnelStages(slice: Slice): Stage[] {
  const steps = [
    {
      label: "Started agent setup",
      value: slice.setupSessions,
      detail: `${count(slice.setupEvents)} setup events`,
    },
    {
      label: "Connected an agent",
      value: slice.connectedAccounts,
      detail: `${count(slice.connections)} connections`,
    },
    {
      label: "Asked their agent about a stock",
      value: slice.mcpStockContext.accounts,
      detail: `${count(slice.mcpStockContext.calls)} stock lookups`,
    },
    {
      label: "Researched from their agent",
      value: slice.mcpResearchActivation.accounts,
      detail: `${count(slice.mcpResearchActivation.calls)} research calls`,
    },
  ];
  return steps.map((step, index) => ({
    ...step,
    fromPrevious: index === 0 ? null : share(step.value, steps[index - 1].value),
  }));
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
