import { button, headerLink, inlineNotice, panelNote, tableScroll } from "../control-styles";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowRight, Download } from "lucide-react";
import { exportDaily } from "../api";
import { AudiencePanels } from "../breakdowns";
import { DateFilters, InvalidRange } from "../date-filters";
import {
  change,
  dayLabel,
  formatCount,
  formatMetric,
  hasObservation,
  missingValue,
  rangeDays,
  readable,
  trafficCoverage,
} from "../model";
import { PagesSection } from "../pages-report";
import { useRangeParams, useReport, useReportQuery } from "../state";
import { TrafficChart } from "../traffic-chart";
import type { Breakdowns, Traffic } from "../types";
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
  Status,
} from "../ui";
import { ReportGate } from "./gate";

export function TrafficPage() {
  return (
    <ReportGate>
      <PageHeader
        title="Traffic"
        description="Who visits oren.finance, where they come from and what they read."
        actions={<DateFilters />}
      />
      <TrafficReport />
    </ReportGate>
  );
}

function TrafficReport() {
  const { valid, from, to } = useReport();
  const query = useReportQuery<Traffic>("traffic");
  const previous = useReportQuery<Traffic>("traffic", "", { previous: true });
  // Started with the traffic query so the panels do not wait for the chart.
  const breakdowns = useReportQuery<Breakdowns>("breakdowns");
  if (!valid) return <InvalidRange />;
  const days = rangeDays(from, to);
  const traffic = query.data;
  const coverage = traffic && trafficCoverage(traffic.daily);
  const before = previous.data && trafficCoverage(previous.data.daily);
  const uniques = traffic?.dailyUniques.days ?? [];
  const averageUniques = uniques.length
    ? Math.round(uniques.reduce((sum, day) => sum + day.value, 0) / uniques.length)
    : null;
  const visitors = traffic?.distinctDurableVisitorsFirstSeenInRange;
  const newVisitors =
    coverage?.recordedPageviews == null || !hasObservation(visitors)
      ? null
      : visitors.value;
  const previousVisitors = previous.data?.distinctDurableVisitorsFirstSeenInRange;
  return (
    <>
      {query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <StatStrip dimmed={query.isPlaceholderData}>
          <Stat
            label="Pageviews"
            loading={query.isPending}
            value={
              coverage?.recordedPageviews != null
                ? formatMetric(coverage.recordedPageviews)
                : missingValue
            }
            detail={
              <Delta
                ratio={change(coverage?.recordedPageviews, before?.recordedPageviews)}
                days={days}
              />
            }
          />
          <Stat
            label="New visitors"
            loading={query.isPending}
            value={newVisitors == null ? missingValue : formatMetric(newVisitors)}
            detail={
              <Delta
                ratio={change(
                  newVisitors,
                  hasObservation(previousVisitors) ? previousVisitors.value : null,
                )}
                days={days}
              />
            }
          />
          <Stat
            label="Visitors a day"
            loading={query.isPending}
            value={averageUniques == null ? missingValue : formatMetric(averageUniques)}
            detail="Average daily uniques"
          />
          <Stat
            label="Days with data"
            loading={query.isPending}
            value={
              coverage && traffic
                ? `${traffic.daily.length - coverage.missing} of ${traffic.daily.length}`
                : missingValue
            }
            detail={coverage?.partial ? "Some days are partial" : "Every day complete"}
          />
        </StatStrip>
      )}
      <PageviewsPanel query={query} />
      <AudiencePanels query={breakdowns} rows={8} />
      <PagesSection />
      {traffic && <DailyTable traffic={traffic} />}
    </>
  );
}

/** Daily pageviews and uniques as a chart. The overview links here; this page exports it. */
export function PageviewsPanel({
  query,
  overview = false,
  className = "",
}: {
  query: UseQueryResult<Traffic>;
  overview?: boolean;
  className?: string;
}) {
  const { params } = useRangeParams();
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const title = "Pageviews";
  if (query.isPending)
    return (
      <Panel title={title} className={className}>
        <Loading />
      </Panel>
    );
  if (query.error)
    return (
      <ErrorState
        className={className}
        error={query.error}
        retry={() => void query.refetch()}
      />
    );
  const traffic = query.data;
  const { recordedPageviews, partial, missing } = trafficCoverage(traffic.daily);
  const observed = traffic.daily.filter(hasObservation);
  const busiest = observed.length
    ? observed.reduce((best, day) => (day.value > best.value ? day : best))
    : null;
  async function download() {
    setExportError("");
    setExporting(true);
    try {
      await exportDaily(params);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }
  return (
    <Panel
      title={title}
      description={
        busiest
          ? `Busiest day: ${dayLabel(busiest.day)}, ${busiest.value.toLocaleString("en-US")}`
          : "Each day in the selected dates"
      }
      className={className}
      dimmed={query.isPlaceholderData}
      action={
        overview ? (
          <Link className={headerLink} to="/traffic">
            Traffic <Icon icon={ArrowRight} size={14} />
          </Link>
        ) : (
          <button className={button} onClick={() => void download()} disabled={exporting}>
            <Icon icon={Download} size={15} />
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        )
      }
    >
      {exportError && (
        <div className={`${inlineNotice} mx-5 mb-3`} role="alert">
          {exportError}
        </div>
      )}
      {recordedPageviews != null ? (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 pb-1 text-[13px] text-muted" aria-hidden="true">
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-[3px] bg-chart-bar" />
              Pageviews
            </span>
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-[3px] bg-chart-bar-strong" />
              Visitors
            </span>
          </div>
          <TrafficChart days={traffic.daily} uniques={traffic.dailyUniques.days} />
        </>
      ) : (
        <Empty title="No visits recorded for these dates" />
      )}
      {recordedPageviews != null && (missing > 0 || partial) && (
        <p className="px-5 pb-4 text-[13px] text-muted">
          {[
            missing > 0 && "Gaps are days without data.",
            partial && "Faded columns are partial days.",
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
    </Panel>
  );
}

function DailyTable({ traffic }: { traffic: Traffic }) {
  const uniques = new Map(traffic.dailyUniques.days.map((day) => [day.day, day.value]));
  return (
    <details className="group rounded-2xl border border-border bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
        Each day
        <span className="text-[13px] font-normal text-muted group-open:hidden">
          Show {traffic.daily.length} days
        </span>
        <span className="hidden text-[13px] font-normal text-muted group-open:inline">
          Hide
        </span>
      </summary>
      <div className={tableScroll}>
        <table>
          <thead>
            <tr>
              <th>Day</th>
              <th className="text-right">Pageviews</th>
              <th className="text-right">Visitors</th>
              <th>Coverage</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {[...traffic.daily].reverse().map((day) => (
              <tr key={day.day}>
                <td className="whitespace-nowrap">
                  <time dateTime={day.day}>{dayLabel(day.day)}</time>
                </td>
                <td className="text-right font-money tabular-nums">{formatCount(day)}</td>
                <td className="text-right font-money tabular-nums">
                  {uniques.get(day.day)?.toLocaleString("en-US") ?? missingValue}
                </td>
                <td>
                  <Status value={day.status === "unavailable" ? "no data" : day.status} />
                  {day.reason && day.reason !== "no_observation" && (
                    <span className="block max-w-60 truncate text-[13px] text-muted">
                      {readable(day.reason)}
                    </span>
                  )}
                </td>
                <td className="text-muted">{readable(day.source)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={panelNote}>
        Visitors are counted separately each day, so one person on two days counts twice.
      </p>
    </details>
  );
}
