"use client";

import { ArrowRight, BookOpen, FileText, MessageSquareText, RefreshCw, ChartPie } from "lucide-react";
import { Button } from "@/components/ui";
import { useStockResearchPanel } from "@/hooks/use-stock-research-panel";
import { useI18n } from "@/i18n/i18n";
import { OrenLogo } from "@/components/brand/oren-logo";
import { CompanyFilings } from "./research/company-filings";
import { DisagreementCard, OrenReadCard, WriterViewsCard } from "./research/research-cards";

export { CompanyFilings };

const researchFeatures = [
  { icon: FileText, label: "research.filings" },
  { icon: MessageSquareText, label: "research.writerViews" },
  { icon: ChartPie, label: "research.orenRead" },
] as const;

export function StockResearchPanel({ assetId }: { assetId: string }) {
  const { t } = useI18n();
  const { auth, wallet, report, loading, errorText, bullishView, bearishView, refresh, recordSource } = useStockResearchPanel(assetId);

  return (
    <section
      aria-labelledby="stock-research-title"
      className="@container/research rounded-2xl border border-border bg-linear-to-br from-accent-lavender/10 via-panel to-panel p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-lavender/35 text-foreground"><BookOpen aria-hidden="true" size={18} strokeWidth={1.5} /></span>
          <div>
            <h2 id="stock-research-title" className="font-display text-base font-semibold">
              {t("research.title")}
            </h2>
            <p className="mt-1 text-xs text-muted">
              {t("research.subtitle")}
            </p>
          </div>
        </div>
        {wallet && <Button
          disabled={loading}
          onClick={refresh}
          size="sm"
        >
          <RefreshCw aria-hidden="true" className={loading ? "animate-spin motion-reduce:animate-none" : undefined} size={13} strokeWidth={1.5} />{loading ? t("research.refreshing") : t("research.refresh")}
        </Button>}
      </div>
      {!wallet && (auth.ready === false || auth.authenticated) ? <p className="mt-5 text-sm text-muted" role="status">{t(auth.ready === false ? "account.loading" : "portfolio.preparingDescription")}</p> : !wallet ? (
        <div className="mt-5 flex flex-col items-start justify-between gap-5 border-t border-border/70 pt-5 @2xl/research:flex-row @2xl/research:items-center">
          <div className="min-w-0">
            <p className="text-sm leading-6">{t("research.signedOut")}</p>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-muted">
              {researchFeatures.map(({ icon: Icon, label }) => <li className="flex items-center gap-1.5" key={label}><Icon aria-hidden="true" size={13} strokeWidth={1.5} />{t(label)}</li>)}
            </ul>
          </div>
          <Button className="shrink-0" disabled={auth.configured === false} onClick={auth.open} variant="primary">{t("account.signIn")}<ArrowRight aria-hidden="true" size={14} strokeWidth={1.5} /></Button>
        </div>
      ) : null}
      {loading && !report && <div className="mt-5 flex items-center gap-2.5 rounded-xl bg-panel-subtle p-4 text-sm text-muted" role="status"><OrenLogo className="shrink-0" size={22} state="processing" />{t("research.loading")}</div>}
      {errorText ? (
        <p role="alert" className="mt-4 text-sm text-negative">
          {errorText}
        </p>
      ) : null}
      {report ? (
        <div className="mt-5 grid gap-4 @3xl/research:grid-cols-2">
          <OrenReadCard onOpenSource={recordSource} report={report} />
          <WriterViewsCard onOpenSource={recordSource} report={report} />
          {report.company ? (
            <CompanyFilings
              company={report.company}
              onOpenSource={recordSource}
            />
          ) : null}
          <DisagreementCard bearishView={bearishView} bullishView={bullishView} onOpenSource={recordSource} report={report} />
          {/* Thesis posting stays off the desk. saveStockThesis remains on the API for a later pass. */}
        </div>
      ) : loading ? (
        <p className="mt-5 text-sm text-muted">{t("research.loading")}</p>
      ) : null}
    </section>
  );
}
