import { hasPermission, missingValue, percent } from "../model";
import { DateFilters, InvalidRange } from "../date-filters";
import { tradeTotals } from "../growth-model";
import { RecordsPanel, useRecords } from "../records";
import { useAuth, useReport, useReportQuery } from "../state";
import { tradeColumns } from "../trade-cells";
import type { Funnel, TradeRow } from "../types";
import { ErrorState, PageHeader, Stat, StatStrip } from "../ui";
import { DashboardGate } from "./gate";

export function TradingPage() {
  const { session } = useAuth();
  const reports = !!session && hasPermission(session, "reports.read");
  return (
    <DashboardGate>
      <PageHeader
        title="Trading"
        description="Trades that agents prepared, and whether people went through with them."
        actions={reports ? <DateFilters utcOnly /> : undefined}
      />
      {reports && <TradeSummary />}
      <TradeList />
    </DashboardGate>
  );
}

function TradeSummary() {
  const { valid } = useReport();
  const query = useReportQuery<Funnel>("funnel");
  if (!valid) return <InvalidRange />;
  if (query.error)
    return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const trades = query.data?.trades;
  const totals = trades && tradeTotals(trades);
  const count = (value?: number) => value?.toLocaleString("en-US") ?? missingValue;
  return (
    <StatStrip dimmed={query.isPlaceholderData}>
      <Stat
        label="Prepared"
        loading={query.isPending}
        value={count(totals?.prepared)}
        detail={
          trades &&
          `${count(trades.preparations.delegated)} delegated, ${count(trades.preparations.browser)} reviewed`
        }
      />
      <Stat
        label="Confirmed"
        loading={query.isPending}
        value={count(totals?.confirmed)}
        detail={
          trades &&
          `${count(trades.confirmed.delegated)} delegated, ${count(trades.confirmed.browser)} reviewed`
        }
      />
      <Stat
        label="Went through"
        loading={query.isPending}
        value={totals ? percent(totals.confirmRate) : missingValue}
        detail="Confirmed out of prepared"
      />
      <Stat
        label="Traders"
        loading={query.isPending}
        value={count(trades?.uniqueActivatedAccounts)}
        detail="Accounts with a confirmed trade"
      />
    </StatStrip>
  );
}

function TradeList() {
  const records = useRecords<TradeRow>("trades");
  return (
    <RecordsPanel
      title="Agent trades"
      description="Every date, newest first. Delegated trades ran on a signer grant; reviewed ones were signed by the user."
      records={records}
      columns={tradeColumns}
      rowKey={(trade) => trade.id}
      empty="No agent trades yet"
    />
  );
}
