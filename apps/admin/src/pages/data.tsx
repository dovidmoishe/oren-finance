import { card } from "../control-styles";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { readable } from "../model";
import type { Coverage } from "../types";
import { DateTime, ErrorState, Loading, PageHeader, Panel } from "../ui";
import { ReportGate } from "./gate";

export function DataPage() {
  return (
    <ReportGate>
      <PageHeader
        title="How we count"
        description="What each number means, how long raw data is kept and when collection started."
      />
      <DataReport />
    </ReportGate>
  );
}

function DataReport() {
  const query = useQuery({
    queryKey: ["report", "coverage"],
    queryFn: () => api<Coverage>("reports/coverage"),
  });
  if (query.isPending)
    return (
      <section className={card}>
        <Loading />
      </section>
    );
  if (query.error)
    return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  const coverage = query.data;
  const facts = [
    ["Raw visits are kept for", `${coverage.rawRetentionDays} days, then rolled into daily totals`],
    [
      "Visitor ids are kept for",
      coverage.identityRetentionDays == null
        ? "As long as the account exists"
        : `${coverage.identityRetentionDays} days`,
    ],
    [
      "Campaign credit goes to",
      `The ${readable(coverage.attribution.model)} tagged visit, within ${coverage.attribution.windowDays} days`,
    ],
    ["Repeat beacons are ignored for", `${coverage.idempotencyRetentionDays} days`],
  ] as const;
  return (
    <>
      <Panel title="Definitions">
        <dl className="grid border-t border-border">
          {Object.entries(coverage.definitions).map(([key, value]) => (
            <Row key={key} term={key.replace(/([A-Z])/g, " $1").toLowerCase()} value={value} />
          ))}
        </dl>
      </Panel>
      <Panel title="Retention">
        <dl className="grid border-t border-border">
          {facts.map(([term, value]) => (
            <Row key={term} term={term} value={value} />
          ))}
        </dl>
      </Panel>
      <Panel title="Collection started">
        <dl className="grid border-t border-border">
          {coverage.collectors.length ? (
            coverage.collectors.map((collector) => (
              <Row
                key={collector.source}
                term={readable(collector.source)}
                value={<DateTime value={collector.startedAt} />}
              />
            ))
          ) : (
            <Row term="No collector yet" value="A source appears after its first accepted visit." />
          )}
        </dl>
      </Panel>
    </>
  );
}

function Row({ term, value }: { term: string; value: ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-border px-5 py-3.5 last:border-b-0 sm:grid-cols-[220px_1fr] sm:gap-6">
      <dt className="text-[13px] font-medium first-letter:uppercase">{term}</dt>
      <dd className="text-[13px] leading-relaxed text-muted">{value}</dd>
    </div>
  );
}
