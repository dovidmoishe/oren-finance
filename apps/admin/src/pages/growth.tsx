import { field, panelNote, tableScroll, twoUp } from "../control-styles";
import { useState } from "react";
import { DateFilters, InvalidRange } from "../date-filters";
import { ActivityBars } from "../activity-bars";
import { agentActivity, lostConnections, returnRate } from "../growth-model";
import { missingValue, percent, readable, totalSlice } from "../model";
import { useReport, useReportQuery } from "../state";
import type { Comparison, Funnel, Retention, Slice } from "../types";
import {
  Empty,
  ErrorState,
  Loading,
  PageHeader,
  Panel,
  Stat,
  StatStrip,
  StatusDot,
} from "../ui";
import { ReportGate } from "./gate";
import { XCardsPanel } from "./x-cards";

export function GrowthPage() {
  return (
    <ReportGate>
      <PageHeader
        title="Growth"
        description="Who connects an agent, who comes back, and which campaigns brought them."
        actions={<DateFilters utcOnly />}
      />
      <GrowthReport />
    </ReportGate>
  );
}

function GrowthReport() {
  const { valid } = useReport();
  const funnel = useReportQuery<Funnel>("funnel", "&groupBy=none");
  const retention = useReportQuery<Funnel>("retention");
  if (!valid) return <InvalidRange />;
  const slice = funnel.data && totalSlice(funnel.data.slices);
  const week = retention.data && returnRate(retention.data.researchRetention7d);
  const month = retention.data && returnRate(retention.data.researchRetention30d);
  return (
    <>
      {funnel.error ? (
        <ErrorState error={funnel.error} retry={() => void funnel.refetch()} />
      ) : (
        <StatStrip dimmed={funnel.isPlaceholderData}>
          <Stat
            label="Connected an agent"
            loading={funnel.isPending}
            value={slice ? slice.connectedAccounts.toLocaleString("en-US") : missingValue}
            detail={slice && `${slice.activeConnections.toLocaleString("en-US")} connections still open`}
          />
          <Stat
            label="Researched in the app"
            loading={funnel.isPending}
            value={slice ? slice.researchAccounts.toLocaleString("en-US") : missingValue}
            detail={slice && `${slice.repeatResearchAccounts.toLocaleString("en-US")} came back to research again`}
          />
          <Stat
            label="Came back within 7 days"
            loading={retention.isPending}
            value={week == null ? missingValue : percent(week)}
            detail={<RetentionDetail value={retention.data?.researchRetention7d} />}
          />
          <Stat
            label="Came back within 30 days"
            loading={retention.isPending}
            value={month == null ? missingValue : percent(month)}
            detail={<RetentionDetail value={retention.data?.researchRetention30d} />}
          />
        </StatStrip>
      )}
      <div className={twoUp}>
        <FunnelPanel />
        <XCardsPanel />
      </div>
      <CampaignPanel />
    </>
  );
}

function RetentionDetail({ value }: { value?: Retention }) {
  if (!value) return null;
  if (returnRate(value) == null) return <>Not enough time has passed</>;
  return (
    <>
      {(value.retained ?? value.value ?? 0).toLocaleString("en-US")} of{" "}
      {(value.denominator ?? 0).toLocaleString("en-US")} first-time researchers
    </>
  );
}

function FunnelPanel() {
  const [grouping, setGrouping] = useState("none");
  const query = useReportQuery<Funnel>("funnel", `&groupBy=${grouping}`);
  return (
    <Panel
      title="Agent activity"
      description="Each count stands on its own: an account can research without setting up in these dates"
      dimmed={query.isPlaceholderData}
      action={
        <label>
          <span className="sr-only">Group agent activity</span>
          <select
            className={`${field} cursor-pointer`}
            value={grouping}
            onChange={(event) => setGrouping(event.target.value)}
          >
            <option value="none">All activity</option>
            <option value="week">By week</option>
            <option value="campaign">By campaign</option>
          </select>
        </label>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState className="mx-5 mb-5" error={query.error} retry={() => void query.refetch()} />
      ) : query.data.slices.length === 0 ? (
        <Empty />
      ) : (
        <>
          <div className="grid gap-6 px-5 pb-5">
            {query.data.slices.map((slice) => (
              <FunnelSlice key={slice.key} slice={slice} heading={grouping !== "none"} />
            ))}
          </div>
          {grouping !== "none" && (
            <p className={panelNote}>An account can appear in several groups.</p>
          )}
        </>
      )}
    </Panel>
  );
}

function FunnelSlice({ slice, heading }: { slice: Slice; heading: boolean }) {
  const lost = lostConnections(slice);
  return (
    <div>
      {heading && <h3 className="mb-2 text-[13px] font-medium">{slice.key}</h3>}
      <ActivityBars stages={agentActivity(slice)} />
      {lost.length > 0 && (
        <p className="mt-4 text-[13px] text-muted">
          Connections lost:{" "}
          {lost.map(([label, value]) => `${value.toLocaleString("en-US")} ${label}`).join(", ")}.
        </p>
      )}
    </div>
  );
}

function CampaignPanel() {
  const [dimension, setDimension] = useState("campaign");
  const query = useReportQuery<Comparison>("compare", `&dimension=${dimension}`);
  return (
    <Panel
      title="Campaigns"
      description="What each tagged link brought in. Rates are descriptive, not significant."
      dimmed={query.isPlaceholderData}
      action={
        <label>
          <span className="sr-only">Compare by</span>
          <select
            className={`${field} cursor-pointer`}
            value={dimension}
            onChange={(event) => setDimension(event.target.value)}
          >
            <option value="campaign">Campaign</option>
            <option value="content">Content</option>
            <option value="term">Term</option>
            <option value="slot">Placement slot</option>
          </select>
        </label>
      }
    >
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState className="mx-5 mb-5" error={query.error} retry={() => void query.refetch()} />
      ) : query.data.rows.length === 0 ? (
        <Empty title="No campaign visits yet">
          Rows appear when visits arrive through a tagged link.
        </Empty>
      ) : (
        <div className={tableScroll}>
          <table>
            <thead>
              <tr>
                <th className="capitalize">{readable(dimension)}</th>
                <th className="text-right">Pageviews</th>
                <th className="text-right">Connections</th>
                <th className="text-right">Researchers</th>
                <th className="text-right">Connection rate</th>
                <th>Sample</th>
              </tr>
            </thead>
            <tbody>
              {query.data.rows.map((row) => {
                const enough = row.sampleSize >= query.data.minimumSample;
                return (
                  <tr key={row.key}>
                    <td className="font-medium">{row.key}</td>
                    <td className="text-right font-money tabular-nums">
                      {query.data.denominator === "pageviews"
                        ? row.sampleSize.toLocaleString("en-US")
                        : missingValue}
                    </td>
                    <td className="text-right font-money tabular-nums">{row.connections}</td>
                    <td className="text-right font-money tabular-nums">{row.researchAccounts}</td>
                    <td className="text-right font-money tabular-nums">{percent(row.connectionRate)}</td>
                    <td>
                      <StatusDot tone={enough ? "good" : "wait"}>
                        {enough ? "Enough to compare" : `Under ${query.data.minimumSample}`}
                      </StatusDot>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
