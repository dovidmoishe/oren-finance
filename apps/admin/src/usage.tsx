import { panelNote, tableScroll } from "./control-styles";
import { useState } from "react";
import { DateFilters, InvalidRange } from "./date-filters";
import { formatMetric, missingValue, share } from "./model";
import { DashboardGate } from "./pages/gate";
import { useRangeParams, useRangeQuery } from "./state";
import {
  accountLabel,
  formatCost,
  modelParts,
  parseUsageReport,
  type UsageAccountRow,
  type UsageModelRow,
  type UsageReport,
} from "./usage-model";
import {
  DateTime,
  Empty,
  ErrorState,
  Loading,
  PageHeader,
  Pager,
  Panel,
  Stat,
  StatStrip,
  Tag,
} from "./ui";

const tokens = (value: number) => value.toLocaleString("en-US");

export function UsagePage() {
  return (
    <DashboardGate>
      <PageHeader
        title="AI usage"
        description="Model tokens and what they cost, for chats with Oren and playbook runs."
        actions={<DateFilters />}
      />
      <UsageReportView />
    </DashboardGate>
  );
}

function UsageReportView() {
  const { params, valid } = useRangeParams();
  const range = params.toString();
  // The page belongs to one date range; a new range starts on page 1.
  const [paging, setPaging] = useState({ range, page: 1 });
  const page = paging.range === range ? paging.page : 1;
  const query = useRangeQuery("dashboard/usage", {
    extra: `&page=${page}`,
    parse: parseUsageReport,
  });
  if (!valid) return <InvalidRange />;
  return (
    <>
      <UsageMetrics
        report={query.data}
        loading={query.isPending}
        dimmed={query.isPlaceholderData}
      />
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {query.data && query.data.models.length > 0 && (
            <Panel title="By model" description="Where the tokens went" dimmed={query.isPlaceholderData}>
              <ModelTable rows={query.data.models} />
            </Panel>
          )}
          <Panel
            title="By account"
            description="Most tokens first"
            dimmed={query.isPlaceholderData}
          >
            {query.isPending ? (
              <Loading />
            ) : !query.data || query.data.rows.length === 0 ? (
              <Empty title="No usage in these dates">
                Chats and playbook runs will appear here.
              </Empty>
            ) : (
              <AccountTable rows={query.data.rows} />
            )}
            {query.data && (
              <>
                <Pager
                  page={page}
                  hasNext={query.data.hasNext}
                  busy={query.isFetching}
                  onPage={(next) => setPaging({ range, page: next })}
                />
                <p className={panelNote}>{query.data.note}</p>
              </>
            )}
          </Panel>
        </>
      )}
    </>
  );
}

export function UsageMetrics({
  report,
  loading,
  dimmed,
}: {
  report?: UsageReport;
  loading: boolean;
  dimmed: boolean;
}) {
  const totals = report?.totals;
  return (
    <StatStrip dimmed={dimmed}>
      <Stat
        label="Cost"
        loading={loading}
        value={totals ? formatCost(totals.costUsd) : missingValue}
        detail={
          totals?.costUsd === null
            ? "Some runs had no price"
            : "At list prices, not the bill"
        }
      />
      <Stat
        label="Tokens"
        loading={loading}
        value={
          totals
            ? formatMetric(totals.inputTokens + totals.outputTokens)
            : missingValue
        }
        detail={
          totals &&
          `${formatMetric(totals.inputTokens)} in, ${formatMetric(totals.outputTokens)} out`
        }
      />
      <Stat
        label="Runs"
        loading={loading}
        value={totals ? formatMetric(totals.runs) : missingValue}
        detail={
          totals && totals.unattributedRuns > 0
            ? `${formatMetric(totals.unattributedRuns)} not tied to an account`
            : "Chats and playbook runs"
        }
      />
      <Stat
        label="Accounts"
        loading={loading}
        value={totals ? formatMetric(totals.accounts) : missingValue}
        detail={
          totals?.costUsd != null && totals.accounts > 0
            ? `${formatCost(totals.costUsd / totals.accounts)} each on average`
            : "Spent any tokens"
        }
      />
    </StatStrip>
  );
}

export function AccountTable({ rows }: { rows: UsageAccountRow[] }) {
  return (
    <div className={tableScroll}>
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th className="text-right">Chats</th>
            <th className="text-right">Runs</th>
            <th className="text-right">Input</th>
            <th className="text-right">Output</th>
            <th className="text-right">Cost</th>
            <th>Last run</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.userId ?? row.wallet}>
              <td>
                <span
                  className="inline-block max-w-56 truncate align-middle font-mono text-[13px]"
                  title={row.userId ?? row.wallet ?? undefined}
                >
                  {accountLabel(row)}
                </span>
                {row.userId && row.wallet && (
                  <span
                    className="block max-w-60 truncate text-[13px] text-muted"
                    title={row.wallet}
                  >
                    Wallet {row.wallet}
                  </span>
                )}
              </td>
              <td className="text-right font-money tabular-nums">{tokens(row.chatRuns)}</td>
              <td className="text-right font-money tabular-nums">{tokens(row.runs)}</td>
              <td
                className="text-right font-money tabular-nums"
                title={`${tokens(row.cachedInputTokens)} cached`}
              >
                {tokens(row.inputTokens)}
              </td>
              <td
                className="text-right font-money tabular-nums"
                title={`${tokens(row.reasoningTokens)} reasoning`}
              >
                {tokens(row.outputTokens)}
              </td>
              <td className="text-right font-money tabular-nums">{formatCost(row.costUsd)}</td>
              <td>
                <DateTime value={row.lastRunAt} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ModelTable({ rows }: { rows: UsageModelRow[] }) {
  const total = rows.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);
  return (
    <div className={tableScroll}>
      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th>Gateway</th>
            <th className="w-1/4">Share of tokens</th>
            <th className="text-right">Runs</th>
            <th className="text-right">Tokens</th>
            <th className="text-right">Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { gateway, name } = modelParts(row.model);
            const part = share(row.inputTokens + row.outputTokens, total) ?? 0;
            return (
              <tr key={row.model}>
                <td className="font-medium">{name}</td>
                <td>{gateway ? <Tag>{gateway}</Tag> : missingValue}</td>
                <td>
                  <span className="flex items-center gap-3">
                    <span className="h-2.5 flex-1 overflow-hidden rounded-[4px] bg-chart-bar/45" aria-hidden="true">
                      <span
                        className="block h-full rounded-[4px] bg-chart-bar-strong"
                        style={{ width: `${Math.max(1, part * 100)}%` }}
                      />
                    </span>
                    <span className="w-12 text-right font-money text-muted tabular-nums">
                      {(part * 100).toFixed(0)}%
                    </span>
                  </span>
                </td>
                <td className="text-right font-money tabular-nums">{tokens(row.runs)}</td>
                <td
                  className="text-right font-money tabular-nums"
                  title={`${tokens(row.inputTokens)} in, ${tokens(row.outputTokens)} out`}
                >
                  {formatMetric(row.inputTokens + row.outputTokens)}
                </td>
                <td className="text-right font-money tabular-nums">{formatCost(row.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
