"use client";

import { BanIcon, CheckCircle2Icon, CircleIcon } from "lucide-react";
import { formatDateTime } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { EVENT_LABEL, checkReading, type RunEventType, type RunView } from "@/lib/strategies";
import { Disclosure, Pill, Section } from "@/components/strategies/parts";
import { DecisionPrices } from "./agent-prices";

const EVENT_TONE: Partial<Record<RunEventType, "positive" | "negative" | "warning" | "muted">> = {
  fill: "positive",
  skip: "warning",
  hold: "negative",
  decision: "muted",
};

/** The target weights of the last decision, such as "QQQ 60%, TLT 40%"; empty when all cash. */
export function targetsText(decision: RunView["decision"]) {
  if (!decision) return "";
  return Object.entries(decision.targets)
    .filter(([, w]) => w > 0)
    .map(([a, w]) => `${a} ${Math.round(w * 100)}%`)
    .join(", ");
}

/** What the agent holds or aims for now and when it checks next; the checks behind it sit under Why. */
export function AgentNow({ run }: { run: RunView }) {
  const { locale, t } = useI18n();
  const ended = run.status === "ended";
  const targets = targetsText(run.decision);
  const holding = run.book ? Object.keys(run.book.positions) : [];
  return (
    <Section title={t("agents.now.title")} aside={run.decision ? <span className="text-xs text-muted">{formatDateTime(run.decision.at, locale)}</span> : null}>
      {run.holdReasons.length > 0 && (
        <ul className="mb-3 space-y-1 rounded-xl border border-warning-border bg-warning-surface p-3 text-sm">
          {run.holdReasons.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      <p className="text-sm">
        {run.decision
          ? targets ? t("strategies.run.targets", { targets }) : t("strategies.run.targetsCash")
          : holding.length ? t("strategies.run.holding", { assets: holding.join(", ") }) : t("strategies.run.decidesDaily")}
        {" "}
        {ended
          ? t("agents.now.ended")
          : run.nextAt ? t("agents.now.nextCheck", { time: formatDateTime(run.nextAt, locale) }) : null}
      </p>
      {run.decision && (
        <div className="mt-2">
          {run.decision.checks.length > 0 && (
            <Disclosure title={t("agents.now.why")} summary={t("agents.now.whySummary", { count: run.decision.checks.length })}>
              <ul className="space-y-1.5">
                {run.decision.checks.map((c) => {
                  const reading = checkReading(c, locale, t);
                  return (
                    <li key={c.id} className="flex items-start gap-2 text-sm">
                      {c.pass
                        ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-label={t("strategies.run.met")} />
                        : <CircleIcon className="mt-0.5 size-4 shrink-0 text-muted" aria-label={t("strategies.run.notMet")} />}
                      <span>{c.label}{reading && <span className="text-muted"> · {reading}</span>}</span>
                    </li>
                  );
                })}
              </ul>
            </Disclosure>
          )}
          <Disclosure
            title={t("agents.prices.read")}
            summary={run.decision.inputs ? t("agents.prices.readSummary", { count: run.decision.inputs.prices.length }) : t("agents.prices.notRecorded")}
          >
            <DecisionPrices inputs={run.decision.inputs} />
          </Disclosure>
        </div>
      )}
    </Section>
  );
}

/** Every recorded event, newest first as the API sends them, with its explanation verbatim. */
export function AgentActivity({ events }: { events: RunView["events"] }) {
  const { locale, t } = useI18n();
  return (
    <Section title={t("strategies.run.whatHappened")}>
      {events.length === 0 ? (
        <p className="text-sm text-muted">{t("strategies.run.nothingYet")}</p>
      ) : (
        <ol className="space-y-3">
          {events.map((e) => (
            <li key={e.id} className="flex gap-3">
              <div className="w-20 shrink-0 pt-0.5">
                <Pill tone={EVENT_TONE[e.type] ?? "muted"}>{e.type === "hold" ? <BanIcon className="size-3" aria-hidden /> : null}{t(EVENT_LABEL[e.type])}</Pill>
              </div>
              <div className="min-w-0">
                <p className="text-sm">{e.explanation}</p>
                {e.type === "decision" && e.inputs && (
                  <Disclosure title={t("agents.prices.read")} summary={t("agents.prices.readSummary", { count: e.inputs.prices.length })}>
                    <DecisionPrices inputs={e.inputs} />
                  </Disclosure>
                )}
                <p className="mt-0.5 text-[11px] text-muted">{formatDateTime(e.at, locale)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
