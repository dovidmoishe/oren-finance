import { useId, useState } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import {
  field,
  panelNote,
  quietButton,
  segment,
  segmentGroup,
  tableScroll,
  twoUp,
} from "./control-styles";
import { dayLabel } from "./model";
import {
  channelLabels,
  PAGE_CHANNELS,
  pageFilterParams,
  parsePageReport,
  type PageChannelFilter,
  type PageFilters,
  type PageList,
  type PageReport,
} from "./pages-model";
import { useReportQuery } from "./state";
import { Empty, ErrorState, Loading, Panel } from "./ui";

const DEFAULT_ROWS = 10;

/** Top pages and landing pages for the selected dates, with source and route filters. */
export function PagesSection() {
  const [filters, setFilters] = useState<PageFilters>({
    channel: "all",
    group: "path",
    match: "",
  });
  const query = useReportQuery("pages", pageFilterParams(filters), {
    parse: parsePageReport,
  });
  return (
    <section className="grid gap-3" aria-label="Pages">
      <h2 className="pt-4 text-xl font-medium tracking-[-0.03em]">Pages</h2>
      <PageFilterBar
        filters={filters}
        report={query.data}
        onChange={(next) => setFilters((old) => ({ ...old, ...next }))}
      />
      <PageResults query={query} />
    </section>
  );
}

export function PageResults({ query }: { query: UseQueryResult<PageReport> }) {
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  return <PageTables report={query.data} dimmed={query.isPlaceholderData} />;
}

export function PageFilterBar({
  filters,
  report,
  onChange,
}: {
  filters: PageFilters;
  report?: PageReport;
  onChange: (next: Partial<PageFilters>) => void;
}) {
  const routeId = useId();
  const visits = new Map(
    report?.channels.map((item) => [item.channel, item.visits]) ?? [],
  );
  const routes = report?.routes ?? [];
  const options: PageChannelFilter[] = ["all", ...PAGE_CHANNELS];
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <div className={segmentGroup} role="group" aria-label="Visit source">
        {options.map((channel) => {
          const count = channel === "all" ? undefined : visits.get(channel);
          return (
            <button
              key={channel}
              type="button"
              aria-pressed={filters.channel === channel}
              className={segment(filters.channel === channel)}
              onClick={() => onChange({ channel })}
            >
              {channelLabels[channel]}
              {count !== undefined && (
                <span className="ml-1.5 tabular-nums opacity-70">
                  {count.toLocaleString("en-US")}
                  <span className="sr-only"> visits</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className={segmentGroup} role="group" aria-label="Group pages">
        <button
          type="button"
          aria-pressed={filters.group === "path"}
          className={segment(filters.group === "path")}
          onClick={() => onChange({ group: "path" })}
        >
          Each page
        </button>
        <button
          type="button"
          aria-pressed={filters.group === "route"}
          className={segment(filters.group === "route")}
          onClick={() => onChange({ group: "route" })}
        >
          By route
        </button>
      </div>
      <label htmlFor={routeId} className="sr-only">
        Pages to include
      </label>
      <select
        id={routeId}
        className={field}
        value={filters.match}
        onChange={(event) => onChange({ match: event.target.value })}
      >
        <option value="">All pages</option>
        {routes.map((route) => (
          <option key={route} value={route}>
            {route}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PageTables({
  report,
  dimmed = false,
}: {
  report: PageReport;
  dimmed?: boolean;
}) {
  const filtered = report.channel !== "all";
  const source = channelLabels[report.channel].toLowerCase();
  const splitNote =
    report.splitFrom === null
      ? "Landing pages and source filters have no data in these dates yet. They are recorded from this update onward, and back as far as raw visits are kept."
      : `Landing pages and source filters count from ${dayLabel(report.splitFrom)}.`;
  // Route rows start with the same rollup as the source data, so splitFrom also
  // marks the first day a route counts a visit to two of its pages once.
  const routeNote =
    report.group !== "route"
      ? ""
      : report.splitFrom === null
        ? " A route adds up its pages' visits on these dates, so one visit to two of its pages counts twice."
        : ` Routes count each visit once from ${dayLabel(report.splitFrom)}. Before that, one visit to two of a route's pages counts twice.`;
  return (
    <div
      className={`${twoUp} transition-opacity ${dimmed ? "opacity-60" : ""}`}
    >
      <PageTable
        title="Top pages"
        subtitle={
          filtered
            ? `Pages seen in visits from ${source}`
            : "Pages by pageviews"
        }
        list={report.pages}
        columns={["pageviews", "visitors", "visits"]}
        empty={
          filtered && report.splitFrom === null
            ? "No source data for these dates yet."
            : "No pageviews in these dates."
        }
        note={
          filtered
            ? splitNote
            : `Visitors are daily unique visitors added up, so one person on two days counts twice.${routeNote}`
        }
      />
      <PageTable
        title="Landing pages"
        subtitle={
          filtered
            ? `First page of visits from ${source}`
            : "First page of each visit"
        }
        list={report.landings}
        columns={["visits", "visitors"]}
        empty={
          report.splitFrom === null
            ? "No landing page data for these dates yet."
            : "No visits in these dates."
        }
        note={splitNote}
      />
    </div>
  );
}

type Column = "pageviews" | "visits" | "visitors";
const columnLabels: Record<Column, string> = {
  pageviews: "Pageviews",
  visits: "Visits",
  visitors: "Visitors",
};

function PageTable({
  title,
  subtitle,
  list,
  columns,
  empty,
  note,
}: {
  title: string;
  subtitle: string;
  list: PageList;
  columns: Column[];
  empty: string;
  note: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? list.rows : list.rows.slice(0, DEFAULT_ROWS);
  return (
    <Panel title={title} description={subtitle}>
      {visible.length ? (
        <>
          <div className={tableScroll}>
            <table>
              <thead>
                <tr>
                  <th>Page</th>
                  {columns.map((column) => (
                    <th key={column} className="text-right!">
                      {columnLabels[column]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.key}>
                    <td className="max-w-0 w-full">
                      <span
                        className="block truncate font-mono text-[13px]"
                        title={row.key}
                      >
                        {row.key}
                      </span>
                    </td>
                    {columns.map((column) => (
                      <td
                        key={column}
                        className="text-right font-money tabular-nums"
                      >
                        {row[column].toLocaleString("en-US")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.rows.length > DEFAULT_ROWS && (
            <button
              type="button"
              className={`${quietButton} mx-3 mb-3 self-start`}
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
            >
              {expanded ? "Show fewer" : `Show all ${list.rows.length}`}
            </button>
          )}
        </>
      ) : (
        <Empty title={empty} />
      )}
      <p className={panelNote}>
        {list.otherPages > 0 &&
          `${list.otherPages.toLocaleString("en-US")} more ${list.otherPages === 1 ? "page is" : "pages are"} not listed. `}
        {note}
      </p>
    </Panel>
  );
}
