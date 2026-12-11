"use client";

import Link from "next/link";
import { ArrowUpRightIcon, EyeIcon, SparklesIcon } from "lucide-react";
import { Button, formatDateTime } from "@/components/ui";
import { useI18n } from "@/i18n/i18n";
import { proposalLines, retestId, writtenByAgent, type RunFinding } from "@/lib/strategy-watch";
import { agentTestHref } from "@/lib/agent-routes";
import { FormErrors, Section } from "./parts";

/**
 * The Watcher on the run page: what it found after the last close, the
 * agent's note, and the change it proposes. Nothing changes until the user
 * taps Apply.
 */
export function RunFindings({
  findings,
  loading,
  busyId,
  error,
  ended,
  onAct,
}: {
  findings: RunFinding[] | undefined;
  loading: boolean;
  busyId: string | null;
  error: string | null;
  ended: boolean;
  onAct: (findingId: string, action: "apply" | "dismiss") => void;
}) {
  const { locale, t } = useI18n();
  return (
    <Section title={t("strategies.watch.title")} aside={<span className="text-xs text-muted">{t("strategies.watch.aside")}</span>}>
      {!findings || findings.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <EyeIcon className="size-4 shrink-0" aria-hidden />
          {loading ? t("strategies.watch.loading") : t("strategies.watch.empty")}
        </p>
      ) : (
        <ul className="space-y-3">
          {findings.map((f) => {
            const lines = f.proposal ? proposalLines(f.proposal) : [];
            const busy = busyId === f.id;
            const retest = retestId(f);
            return (
              <li key={f.id} className="rounded-xl border border-border p-3">
                <p className="text-sm">{f.note}</p>
                <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
                  {writtenByAgent(f) && <SparklesIcon className="size-3" aria-hidden />}
                  {writtenByAgent(f) ? t("strategies.watch.byAgent") : t("strategies.watch.byChecks")}
                  {" · "}
                  {formatDateTime(f.openedAt, locale)}
                </p>
                {retest && (
                  <Link
                    href={agentTestHref(retest)}
                    className="mt-2 inline-flex items-center gap-1 text-xs text-muted underline-offset-2 hover:text-foreground hover:underline"
                  >
                    {t("strategies.watch.seeRetest")}
                    <ArrowUpRightIcon className="size-3" aria-hidden />
                  </Link>
                )}
                {lines.length > 0 && (
                  <div className="mt-3 rounded-lg bg-panel-subtle p-3">
                    <p className="text-xs font-medium">{t("strategies.watch.proposed")}</p>
                    <ul className="mt-1 space-y-0.5 text-sm tabular-nums">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
                    {f.proposal?.reason && <p className="mt-1 text-xs text-muted">{f.proposal.reason}</p>}
                  </div>
                )}
                {!ended && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {lines.length > 0 && (
                      <Button size="sm" variant="primary" disabled={busyId !== null} onClick={() => onAct(f.id, "apply")}>
                        {busy ? t("strategies.watch.applying") : t("strategies.watch.apply")}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => onAct(f.id, "dismiss")}>
                      {t("strategies.watch.dismiss")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <div className="mt-3"><FormErrors errors={[error]} /></div>}
    </Section>
  );
}
