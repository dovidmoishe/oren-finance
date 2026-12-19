import { panelNote } from "../control-styles";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api } from "../api";
import { dateInZone, exactUsd } from "../model";
import { useReport } from "../state";
import { daysSince, parseXCardReport } from "../x-cards-model";
import { Empty, ErrorState, Loading, Panel } from "../ui";

/** The X stock card campaign: cards made, shared and who they brought in. */
export function XCardsPanel() {
  const { from } = useReport();
  const today = dateInZone(new Date(), "UTC");
  const days = daysSince(from, today);
  const query = useQuery({
    queryKey: ["report", "x-cards", days],
    queryFn: async () => parseXCardReport(await api<unknown>(`reports/x-cards?days=${days}`)),
    placeholderData: keepPreviousData,
  });
  const report = query.data;
  const figures = report
    ? ([
        ["Cards made", report.cards],
        ["Cards shared", report.sharedCards],
        ["Made from a friend’s card", report.referred],
        ["Baskets started", report.baskets.created],
      ] as const)
    : [];
  return (
    <Panel
      title="X cards"
      // The report counts whole 24-hour periods back from now, not from a
      // calendar day, so the panel names that window rather than a start date.
      description={`Past ${days} ${days === 1 ? "day" : "days"}, counted back from now`}
      dimmed={query.isPlaceholderData}
    >
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState className="mx-5 mb-5" error={query.error} retry={() => void query.refetch()} />
      ) : !report || report.cards === 0 ? (
        <Empty title="No X cards made in these dates" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 px-5 pb-5">
            {figures.map(([label, value]) => (
              <div key={label}>
                <dt className="text-[13px] text-muted">{label}</dt>
                <dd className="font-money text-xl font-medium tracking-[-0.02em] tabular-nums">
                  {value.toLocaleString("en-US")}
                </dd>
              </div>
            ))}
          </dl>
          {report.topReferrers.length > 0 && (
            <div className="border-t border-border px-5 py-4">
              <h3 className="text-[13px] text-muted">Brought in the most friends</h3>
              <ol className="mt-2 grid gap-1.5 text-[13px]">
                {report.topReferrers.slice(0, 5).map((row) => (
                  <li key={row.username} className="flex justify-between gap-3">
                    <span className="truncate">@{row.username}</span>
                    <span className="font-money tabular-nums">{row.cards.toLocaleString("en-US")}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className={panelNote}>
            X credits used:{" "}
            {exactUsd.format(report.xCredits.spentUsd)}
            {report.xCredits.loadedUsd == null
              ? ""
              : ` of ${exactUsd.format(report.xCredits.loadedUsd)}`}
            .{" "}
            {report.optOuts.inPeriod > 0
              ? `${report.optOuts.inPeriod.toLocaleString("en-US")} ${report.optOuts.inPeriod === 1 ? "handle" : "handles"} opted out.`
              : ""}
            {report.baskets.requestedUsd > 0
              ? ` Baskets asked for ${exactUsd.format(report.baskets.requestedUsd)}.`
              : ""}
          </p>
        </>
      )}
    </Panel>
  );
}
