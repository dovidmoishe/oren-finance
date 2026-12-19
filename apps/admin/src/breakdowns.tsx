import { headerLink, panelNote, quietButton, twoUp } from "./control-styles";
import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { UseQueryResult } from "@tanstack/react-query";
import { ArrowRight, Earth } from "lucide-react";
import {
  countryFlag,
  countryName,
  isOrenHost,
  referrerBrand,
  referrerInitial,
  referrerLabel,
  share,
} from "./model";
import type { Breakdown, Breakdowns } from "./types";
import {
  Empty,
  ErrorState,
  Icon,
  Loading,
  Panel,
  RankedList,
  type RankedRow,
} from "./ui";

/** Where visits came from, and from which countries, side by side. */
export function AudiencePanels({
  query,
  rows,
  overview = false,
}: {
  query: UseQueryResult<Breakdowns>;
  rows: number;
  overview?: boolean;
}) {
  return (
    <div className={twoUp}>
      <BreakdownSection query={query} kind="referrers" rows={rows} overview={overview} />
      <BreakdownSection query={query} kind="countries" rows={rows} overview={overview} />
    </div>
  );
}

export function BreakdownSection({
  query,
  kind,
  rows,
  overview = false,
}: {
  query: UseQueryResult<Breakdowns>;
  kind: "countries" | "referrers";
  rows: number;
  overview?: boolean;
}) {
  const title = kind === "countries" ? "Countries" : "Sources";
  if (query.isPending)
    return (
      <Panel title={title}>
        <Loading />
      </Panel>
    );
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const Section = kind === "countries" ? CountriesPanel : ReferrersPanel;
  return (
    <Section
      data={query.data}
      rows={rows}
      overview={overview}
      dimmed={query.isPlaceholderData}
    />
  );
}

interface AudienceProps {
  data: Breakdowns;
  rows: number;
  overview?: boolean;
  dimmed?: boolean;
}
const viewAll = (
  <Link className={headerLink} to="/traffic">
    View all <Icon icon={ArrowRight} size={14} />
  </Link>
);
const attribution =
  "underline decoration-border-strong underline-offset-2 hover:text-foreground";

function ReferrersPanel({ data, rows, overview, dimmed }: AudienceProps) {
  const { referrers } = data;
  return (
    <BreakdownPanel
      title="Sources"
      description="Sites that started a visit"
      breakdown={referrers}
      // Share of every visit, so direct visits still count in the whole.
      denominator={referrers.total + referrers.missing}
      rows={rows}
      other="Other sites"
      action={overview ? viewAll : undefined}
      expandable={!overview}
      dimmed={dimmed}
      label={(key) => (
        <>
          <ReferrerIcon host={key} />
          <span className="truncate" title={key}>
            {referrerLabel(key)}
          </span>
        </>
      )}
      empty="No visits came from another site in these dates."
      note={
        referrers.missing > 0
          ? `${referrers.missing.toLocaleString("en-US")} direct ${referrers.missing === 1 ? "visit" : "visits"} had no referring site.`
          : undefined
      }
    />
  );
}

/**
 * A referrer's logo from the bundled brand set, Oren's mark for its own sites,
 * or its initial. Nothing is fetched, so no third party learns where visits
 * come from and the CSP stays closed.
 */
export function ReferrerIcon({ host }: { host: string }) {
  const tile =
    "grid size-5 shrink-0 place-items-center rounded-md bg-surface shadow-ring";
  if (isOrenHost(host))
    return (
      <span className={tile} aria-hidden="true">
        <img src="/oren-mark.svg" alt="" className="size-3.5" />
      </span>
    );
  const brand = referrerBrand(host);
  if (brand)
    return (
      <span className={tile} aria-hidden="true" data-brand={brand.title}>
        <svg
          viewBox="0 0 24 24"
          className="size-3 fill-foreground"
          style={brand.color ? { fill: brand.color } : undefined}
        >
          <path d={brand.path} />
        </svg>
      </span>
    );
  return (
    <span
      className={`${tile} font-money text-[13px] leading-none font-medium text-muted`}
      aria-hidden="true"
    >
      {referrerInitial(host)}
    </span>
  );
}

function CountriesPanel({ data, rows, overview, dimmed }: AudienceProps) {
  const { countries, geolocation } = data;
  return (
    <BreakdownPanel
      title="Countries"
      description="From each visit’s IP address, which isn’t stored"
      breakdown={countries}
      denominator={countries.total}
      rows={rows}
      other="Other countries"
      action={overview ? viewAll : undefined}
      expandable={!overview}
      dimmed={dimmed}
      label={(key) => (
        <>
          <span
            className="grid w-5 shrink-0 place-items-center font-flag text-base leading-none"
            aria-hidden="true"
          >
            {countryFlag(key) || <Icon icon={Earth} size={15} />}
          </span>
          <span className="truncate">{countryName(key)}</span>
        </>
      )}
      empty={
        geolocation.database
          ? "No visits with a country in these dates."
          : "Countries aren’t being recorded yet."
      }
      note={
        <>
          {!geolocation.database &&
            "The location database isn’t loaded, so new visits have no country. "}
          {countries.missing > 0 &&
            `${countries.missing.toLocaleString("en-US")} ${countries.missing === 1 ? "visit has" : "visits have"} no country. `}
          <a
            className={attribution}
            href={geolocation.attributionUrl}
            rel="noreferrer"
            target="_blank"
          >
            IP Geolocation by {geolocation.provider}
          </a>
          {" · Flags by "}
          <a
            className={attribution}
            href="https://github.com/twitter/twemoji"
            rel="noreferrer"
            target="_blank"
          >
            Twemoji
          </a>
          {", "}
          <a
            className={attribution}
            href="https://creativecommons.org/licenses/by/4.0/"
            rel="noreferrer"
            target="_blank"
          >
            CC BY 4.0
          </a>
        </>
      }
    />
  );
}

function BreakdownPanel({
  title,
  description,
  breakdown,
  denominator,
  rows,
  other,
  label,
  empty,
  note,
  action,
  expandable = true,
  dimmed = false,
}: {
  title: string;
  description: string;
  breakdown: Breakdown;
  denominator: number;
  rows: number;
  other: string;
  label: (key: string) => ReactNode;
  empty: string;
  note?: ReactNode;
  action?: ReactNode;
  expandable?: boolean;
  dimmed?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? breakdown.rows : breakdown.rows.slice(0, rows);
  const list: RankedRow[] = visible.map((item) => ({
    key: item.key,
    label: label(item.key),
    value: item.visits,
    share: share(item.visits, denominator),
  }));
  if (expanded && breakdown.otherVisits > 0)
    list.push({
      key: "__other",
      label: other,
      value: breakdown.otherVisits,
      share: share(breakdown.otherVisits, denominator),
      muted: true,
    });
  return (
    <Panel title={title} description={description} action={action} dimmed={dimmed}>
      {list.length ? (
        <>
          <RankedList rows={list} unit="visits" label={`Visits by ${title.toLowerCase()}`} />
          {expandable && breakdown.rows.length > rows && (
            <button
              className={`${quietButton} mx-3 mb-3 self-start`}
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
            >
              {expanded ? "Show fewer" : `Show all ${breakdown.rows.length}`}
            </button>
          )}
        </>
      ) : (
        <Empty title={empty} />
      )}
      {note && <p className={panelNote}>{note}</p>}
    </Panel>
  );
}
