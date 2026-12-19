import { card, headerLink, splitWide } from "../control-styles";
import { Link } from "@tanstack/react-router";
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { AudiencePanels } from "../breakdowns";
import { DateFilters, InvalidRange } from "../date-filters";
import { ActivityBars } from "../activity-bars";
import { agentActivity } from "../growth-model";
import {
  change,
  exactUsd,
  formatMetric,
  formatUsd,
  hasPermission,
  missingValue,
  rangeDays,
  totalSlice,
  trafficCoverage,
} from "../model";
import { useRecords, RecordsPanel } from "../records";
import { useAuth, useRangeQuery, useReport, useReportQuery } from "../state";
import { tradeColumns } from "../trade-cells";
import type { Activity, Breakdowns, Funnel, TradeRow, Traffic } from "../types";
import {
  Delta,
  Empty,
  ErrorState,
  Icon,
  Loading,
  PageHeader,
  Panel,
  Stat,
  StatStrip,
} from "../ui";
import { PageviewsPanel } from "./traffic";

export function OverviewPage() {
  const { session } = useAuth();
  if (!session || !hasPermission(session, "reports.read"))
    return <AvailableSections />;
  return (
    <>
      <PageHeader
        title="Overview"
        description="How Oren did in the selected dates, against the same number of days before."
        actions={<DateFilters />}
      />
      <OverviewReport operations={hasPermission(session, "dashboard.access")} />
    </>
  );
}

function OverviewReport({ operations }: { operations: boolean }) {
  const { valid } = useReport();
  const traffic = useReportQuery<Traffic>("traffic");
  // Started with the traffic query so the panels do not wait for the chart.
  const breakdowns = useReportQuery<Breakdowns>("breakdowns");
  if (!valid) return <InvalidRange />;
  return (
    <>
      <HeadlineStats traffic={traffic} />
      <div className={splitWide}>
        <PageviewsPanel query={traffic} overview />
        <AgentFunnel />
      </div>
      <AudiencePanels query={breakdowns} rows={5} overview />
      {operations && <RecentTrades />}
    </>
  );
}

/** The four numbers that say how the period went, each against the period before. */
function HeadlineStats({ traffic }: { traffic: UseQueryResult<Traffic> }) {
  const { from, to } = useReport();
  const days = rangeDays(from, to);
  const activity = useRangeQuery<Activity>("dashboard/activity");
  const before = useRangeQuery<Activity>("dashboard/activity", { previous: true });
  const trafficBefore = useReportQuery<Traffic>("traffic", "", { previous: true });
  const now = activity.data;
  const then = before.data;
  const pageviews = traffic.data && trafficCoverage(traffic.data.daily).recordedPageviews;
  const pageviewsBefore =
    trafficBefore.data && trafficCoverage(trafficBefore.data.daily).recordedPageviews;
  if (activity.error)
    return <ErrorState error={activity.error} retry={() => void activity.refetch()} />;
  return (
    <StatStrip dimmed={activity.isPlaceholderData}>
      <Stat
        label="Trading volume"
        loading={activity.isPending}
        value={now ? formatUsd(now.volumeUsd) : missingValue}
        title={now ? exactUsd.format(now.volumeUsd) : undefined}
        detail={<Delta ratio={change(now?.volumeUsd, then?.volumeUsd)} days={days} />}
      />
      <Stat
        label="Trades"
        loading={activity.isPending}
        value={now ? formatMetric(now.trades) : missingValue}
        detail={<Delta ratio={change(now?.trades, then?.trades)} days={days} />}
      />
      <Stat
        label="Chats with Oren"
        loading={activity.isPending}
        value={now ? formatMetric(now.chats) : missingValue}
        detail={<Delta ratio={change(now?.chats, then?.chats)} days={days} />}
      />
      <Stat
        label="Pageviews"
        loading={traffic.isPending}
        value={pageviews != null ? formatMetric(pageviews) : missingValue}
        detail={<Delta ratio={change(pageviews, pageviewsBefore)} days={days} />}
      />
    </StatStrip>
  );
}

/** How far people got with connecting an agent, step by step. */
function AgentFunnel() {
  const query = useReportQuery<Funnel>("funnel", "&groupBy=none");
  const slice = query.data && totalSlice(query.data.slices);
  return (
    <Panel
      title="Agent activity"
      description="Setups, connections and use in these UTC days"
      dimmed={query.isPlaceholderData}
      action={
        <Link className={headerLink} to="/growth">
          Growth <Icon icon={ArrowRight} size={14} />
        </Link>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState className="mx-5 mb-5" error={query.error} retry={() => void query.refetch()} />
      ) : !slice ? (
        <Empty />
      ) : (
        <div className="px-5 pt-1 pb-5">
          <ActivityBars stages={agentActivity(slice)} compact />
        </div>
      )}
    </Panel>
  );
}

function RecentTrades() {
  const records = useRecords<TradeRow>("trades");
  return (
    <RecordsPanel
      title="Latest agent trades"
      description="Newest first, any date"
      records={records}
      columns={tradeColumns}
      rowKey={(trade) => trade.id}
      empty="No agent trades yet"
      limit={5}
      action={
        <Link className={headerLink} to="/trading">
          Trading <Icon icon={ArrowRight} size={14} />
        </Link>
      }
    />
  );
}

/** For an admin without growth reports: where they can go instead. */
function AvailableSections() {
  const { session } = useAuth();
  const links = [
    ...(session && hasPermission(session, "dashboard.access")
      ? [
          { to: "/trading", label: "Trading" },
          { to: "/agents", label: "Agents" },
          { to: "/usage", label: "AI usage" },
        ]
      : []),
    ...(session?.isMaster ? [{ to: "/team", label: "Team" }] : []),
  ];
  return (
    <>
      <PageHeader
        title="Welcome"
        description="Growth reports aren’t part of your access. Ask your master admin if you need them."
      />
      {links.length > 0 && (
        <nav className={`${card} grid divide-y divide-border`} aria-label="Your sections">
          {links.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="flex items-center justify-between px-5 py-4 text-[15px] transition-colors hover:bg-panel"
            >
              {link.label}
              <Icon icon={ArrowRight} size={16} />
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
