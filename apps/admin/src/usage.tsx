import { button, metricGrid, panelNote, tableScroll } from "./control-styles";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Coins, Cpu } from "lucide-react";
import { api } from "./api";
import { formatMetric, hasPermission, missingValue } from "./model";
import { useAuth, useReport } from "./state";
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
  Badge,
  DateFilters,
  DateTime,
  Empty,
  ErrorState,
  Icon,
  Loading,
  Metric,
  Panel,
  PermissionDenied,
} from "./ui";

const tokens = (value: number) => value.toLocaleString("en-US");

export function UsagePage() {
  const { session } = useAuth();
  const allowed = !!session && hasPermission(session, "dashboard.access");
  const { params, valid } = useReport();
  const range = params.toString();
  // The page belongs to one date range; a new range starts on page 1.
  const [paging, setPaging] = useState({ range, page: 1 });
  const page = paging.range === range ? paging.page : 1;
  const query = useQuery({
    queryKey: ["usage", range, page],
    queryFn: async () =>
      parseUsageReport(await api<unknown>(`dashboard/usage?${range}&page=${page}`)),
    enabled: allowed && valid,
    placeholderData: keepPreviousData,
  });
  if (!allowed) return <PermissionDenied permission="dashboard.access" />;
  return (
    <>
      <DateFilters />
      <UsageMetrics
        report={query.data}
        loading={query.isPending}
        dimmed={query.isPlaceholderData}
      />
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <Panel
            title="Tokens by account"
            subtitle="Most tokens first · chat and strategy runs"
            icon={Coins}
          >
            {query.isPending ? (
              <Loading />
            ) : !query.data || query.data.rows.length === 0 ? (
              <Empty title="No usage in these dates" icon={Coins}>
                Chat messages and strategy runs will appear here.
              </Empty>
            ) : (
              <AccountTable rows={query.data.rows} />
            )}
            {query.data && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted">
                  <span>Page {page}</span>
                  <div className="flex gap-2">
                    <button
                      className={button}
                      disabled={page === 1 || query.isFetching}
                      onClick={() => setPaging({ range, page: page - 1 })}
                    >
                      <Icon icon={ArrowLeft} size={15} />
                      Previous
                    </button>
                    <button
                      className={button}
                      disabled={!query.data.hasNext || query.isFetching}
                      onClick={() => setPaging({ range, page: page + 1 })}
                    >
                      Next
                      <Icon icon={ArrowRight} size={15} />
                    </button>
                  </div>
                </div>
                <p className={panelNote}>{query.data.note}</p>
              </>
            )}
          </Panel>
          {query.data && query.data.models.length > 0 && (
            <Panel
              title="Tokens by model"
              subtitle="Where each model's tokens went"
              icon={Cpu}
            >
              <ModelTable rows={query.data.models} />
            </Panel>
          )}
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
    <div className={metricGrid}>
      <Metric
        label="Tokens"
        value={
          totals
            ? formatMetric(totals.inputTokens + totals.outputTokens)
            : missingValue
        }
        note={
          totals &&
          `${formatMetric(totals.inputTokens)} in · ${formatMetric(totals.outputTokens)} out`
        }
        loading={loading}
        dimmed={dimmed}
      />
      <Metric
        label="Cost"
        value={totals ? formatCost(totals.costUsd) : missingValue}
        note={
          totals?.costUsd === null
            ? "Some runs had no price"
            : "At list prices, not the bill"
        }
        loading={loading}
        dimmed={dimmed}
      />
      <Metric
        label="Accounts"
        value={totals ? formatMetric(totals.accounts) : missingValue}
        note="Spent any tokens"
        loading={loading}
        dimmed={dimmed}
      />
      <Metric
        label="Runs"
        value={totals ? formatMetric(totals.runs) : missingValue}
        note={
          totals && totals.unattributedRuns > 0
            ? `${formatMetric(totals.unattributedRuns)} not tied to an account`
            : "Chat messages and strategy runs"
        }
        loading={loading}
        dimmed={dimmed}
      />
    </div>
  );
}

export function AccountTable({ rows }: { rows: UsageAccountRow[] }) {
  return (
    <div className={tableScroll}>
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th>Chats</th>
            <th>Runs</th>
            <th>Input</th>
            <th>Output</th>
            <th>Cost</th>
            <th>Last run</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.userId ?? row.wallet}>
              <td>
                <span
                  className="inline-block max-w-56 truncate rounded-md bg-panel px-1.5 py-0.5 align-middle font-mono text-[11px] text-muted"
                  title={row.userId ?? row.wallet ?? undefined}
                >
                  {accountLabel(row)}
                </span>
                {row.userId && row.wallet && (
                  <span
                    className="mt-1 block max-w-60 truncate text-[11px] text-muted"
                    title={row.wallet}
                  >
                    Wallet {row.wallet}
                  </span>
                )}
              </td>
              <td className="tabular-nums">{tokens(row.chatRuns)}</td>
              <td className="tabular-nums">{tokens(row.runs)}</td>
              <td
                className="tabular-nums"
                title={`${tokens(row.cachedInputTokens)} cached`}
              >
                {tokens(row.inputTokens)}
              </td>
              <td
                className="tabular-nums"
                title={`${tokens(row.reasoningTokens)} reasoning`}
              >
                {tokens(row.outputTokens)}
              </td>
              <td className="tabular-nums">{formatCost(row.costUsd)}</td>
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
  return (
    <div className={tableScroll}>
      <table>
        <thead>
          <tr>
            <th>Model</th>
            <th>Gateway</th>
            <th>Runs</th>
            <th>Input</th>
            <th>Output</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const { gateway, name } = modelParts(row.model);
            return (
              <tr key={row.model}>
                <td className="font-medium text-foreground">{name}</td>
                <td>{gateway ? <Badge>{gateway}</Badge> : missingValue}</td>
                <td className="tabular-nums">{tokens(row.runs)}</td>
                <td className="tabular-nums">{tokens(row.inputTokens)}</td>
                <td className="tabular-nums">{tokens(row.outputTokens)}</td>
                <td className="tabular-nums">{formatCost(row.costUsd)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
