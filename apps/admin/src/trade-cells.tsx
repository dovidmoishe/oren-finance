import { exactUsd, missingValue, readable, shortDateTime, shortId } from "./model";
import type { Column } from "./records";
import type { TradeRow } from "./types";
import { Identifier, Status } from "./ui";

/** A buy in dollars, a sell in shares, as the intent recorded it. */
export function tradeAmount(trade: TradeRow) {
  if (trade.side === "sell")
    return trade.amountShares != null
      ? `${trade.amountShares} shares`
      : missingValue;
  // amountUsd is a decimal string from Postgres; formatted for display only.
  return trade.amountUsd != null
    ? exactUsd.format(Number(trade.amountUsd))
    : missingValue;
}

/** "Delegated" for signer-grant trades, "Reviewed" for ones the user signed. */
export function laneLabel(mode: string) {
  return mode === "delegated" ? "Delegated" : mode === "browser" ? "Reviewed" : readable(mode);
}

export const tradeColumns: Column<TradeRow>[] = [
  {
    label: "Trade",
    cell: (trade) => (
      <span className="whitespace-nowrap">
        <span className="capitalize">{trade.side}</span>{" "}
        <span className="font-medium">{trade.ticker}</span>
      </span>
    ),
  },
  {
    label: "Amount",
    align: "right",
    cell: (trade) => (
      <span className="font-money whitespace-nowrap tabular-nums">
        {tradeAmount(trade)}
      </span>
    ),
  },
  { label: "Lane", cell: (trade) => laneLabel(trade.mode) },
  {
    label: "Status",
    cell: (trade) => (
      <>
        <Status value={trade.status} />
        {trade.status === "prepared" &&
          new Date(trade.expiresAt).getTime() < Date.now() && (
            <span className="block text-[13px] text-muted">Quote expired</span>
          )}
      </>
    ),
  },
  {
    label: "Account",
    cell: (trade) => <Identifier value={trade.userId} short={shortId(trade.userId)} />,
  },
  {
    label: "Prepared",
    cell: (trade) => (
      <span className="whitespace-nowrap text-muted">
        {shortDateTime(trade.createdAt)}
      </span>
    ),
  },
];
