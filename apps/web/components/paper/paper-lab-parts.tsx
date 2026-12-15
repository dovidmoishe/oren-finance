"use client";

import { useState } from "react";
import { BotIcon, SparklesIcon, WalletIcon } from "lucide-react";
import { cn, formatDateTime } from "@/components/ui";
import { useI18n, type Translate } from "@/i18n/i18n";
import {
  accountValue,
  errorLabel,
  formatUsdc,
  observationOutcome,
  sourceLabel,
  switchOffReason,
  usdc,
  type ObservationTone,
} from "@/lib/paper-lab";
import type { PaperLabAccount, PaperLabAsset, PaperLabObservation, PaperLabRound } from "@/types/paper-lab";

const toneClass: Record<ObservationTone, string> = {
  positive: "border-success-border bg-success-surface text-success",
  negative: "border-error-border bg-error-surface text-error",
  warning: "border-warning-border bg-warning-surface text-warning",
  muted: "border-border bg-panel-subtle text-muted",
  neutral: "border-border bg-panel text-foreground",
};

export function Pill({ tone = "muted", children }: { tone?: ObservationTone; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", toneClass[tone])}>
      {children}
    </span>
  );
}

function logoSource(url: string) {
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice("ipfs://".length)}`;
  return url.startsWith("//") ? `https:${url}` : url;
}

export function AssetLogo({ id, asset, size = 24 }: { id: string; asset?: PaperLabAsset; size?: number }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const ticker = asset?.ticker ?? id;
  if (asset?.logo && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={t("paperLab.logoAlt", { name: asset.name })}
        className="shrink-0 rounded-full bg-asset-surface object-contain"
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        src={logoSource(asset.logo)}
        width={size}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-full bg-panel-subtle text-[10px] font-semibold uppercase text-muted"
      style={{ width: size, height: size }}
    >
      {ticker.replace(/^stock-/, "").slice(0, 2)}
    </span>
  );
}

export function agentName(accountId: string, t: Translate) {
  if (/(^|-)rules$/.test(accountId)) return t("paperLab.rulesBaseline");
  const match = /(?:^|-)trader-(\d+)$/.exec(accountId);
  return match ? t("paperLab.trader", { number: match[1] }) : accountId;
}

export function traderSummary(accounts: PaperLabAccount[], t: Translate) {
  const baselines = accounts.filter((a) => a.policy === "rules").length;
  const agents = t("paperLab.aiAgents", { count: accounts.length - baselines });
  return baselines ? t("paperLab.agentsAndBaselines", { agents, baselines: t("paperLab.rulesBaselines", { count: baselines }) }) : agents;
}

export function signedUsdc(value: number | null, locale: string, t: Translate) {
  if (value === null) return t("paperLab.unknown");
  const body = formatUsdc(Math.abs(value), locale, t);
  return value < 0 ? `−${body}` : `+${body}`;
}

export function percent(value: number, base: number, locale: string) {
  const pct = base ? (value / base) * 100 : 0;
  const body = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(pct));
  return `${pct < 0 ? "−" : "+"}${body}%`;
}

export function SummaryTile({ label, value, detail, tone }: { label: string; value: string; detail?: string; tone?: "positive" | "negative" }) {
  return (
    <div className="rounded-xl border border-border bg-panel p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={cn("mt-1 font-money text-lg font-semibold tabular-nums", tone === "positive" && "text-positive", tone === "negative" && "text-negative")}>{value}</p>
      {detail ? <p className="mt-1 text-xs text-muted">{detail}</p> : null}
    </div>
  );
}

function latestMarks(account: PaperLabAccount) {
  const marks = new Map<string, number | null>();
  for (const obs of account.rounds.at(-1)?.observations ?? []) marks.set(obs.asset, usdc(obs.mark));
  return marks;
}

export function AgentCard({
  account,
  assets,
  onSelect,
  selected,
  startingUsdc,
}: {
  account: PaperLabAccount;
  assets: Record<string, PaperLabAsset>;
  onSelect: (id: string) => void;
  selected: boolean;
  startingUsdc: number;
}) {
  const { locale, t } = useI18n();
  const value = accountValue(account);
  const change = value === null ? null : value - startingUsdc;
  const holdings = Object.keys(account.book.positions);
  const marks = latestMarks(account);
  return (
    <button
      aria-pressed={selected}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border p-4 text-left transition-colors hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-focus",
        selected ? "border-foreground bg-panel-subtle" : "border-border bg-panel",
      )}
      onClick={() => onSelect(account.accountId)}
      type="button"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <BotIcon aria-hidden="true" className="text-muted" size={16} strokeWidth={1.8} />
          {agentName(account.accountId, t)}
        </span>
        <Pill tone={account.status === "observing" ? "positive" : "muted"}>{account.status}</Pill>
      </span>
      <span>
        <span className="block font-money text-lg font-semibold tabular-nums">{formatUsdc(value, locale, t)}</span>
        {change === null ? (
          <span className="block text-xs text-warning">{t("paperLab.noExitQuote")}</span>
        ) : (
          <span className={cn("block text-xs tabular-nums", change < 0 ? "text-negative" : "text-positive")}>
            {signedUsdc(change, locale, t)} ({percent(change, startingUsdc, locale)})
          </span>
        )}
      </span>
      <span className="grid grid-cols-2 gap-2 text-xs">
        <span>
          <span className="block text-muted">{t("paperLab.cash")}</span>
          <span className="font-money tabular-nums">{formatUsdc(usdc(account.book.cash), locale, t)}</span>
        </span>
        <span>
          <span className="block text-muted">{t("paperLab.maxDrawdown")}</span>
          <span className="tabular-nums">
            {account.observedDrawdownPct === null ? t("paperLab.noneYet") : `${account.observedDrawdownPct.toFixed(2)}%`}
          </span>
        </span>
      </span>
      <span className="flex min-h-7 flex-wrap items-center gap-1.5 text-xs">
        {holdings.length ? (
          holdings.map((id) => (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-panel px-1.5 py-0.5" key={id}>
              <AssetLogo asset={assets[id]} id={id} size={16} />
              {assets[id]?.ticker ?? id}
              {marks.get(id) != null ? <span className="font-money text-muted tabular-nums">{formatUsdc(marks.get(id) ?? null, locale, t)}</span> : null}
            </span>
          ))
        ) : (
          <span className="inline-flex items-center gap-1 text-muted">
            <WalletIcon aria-hidden="true" size={14} strokeWidth={1.8} />
            {t("paperLab.allCash")}
          </span>
        )}
      </span>
      {account.lastError ? <span className="text-xs text-warning">{errorLabel(account.lastError, t)}</span> : null}
    </button>
  );
}

function fillAmount(obs: PaperLabObservation, locale: string, t: Translate) {
  if (obs.filled && obs.signal === "buy") return t("paperLab.spent", { amount: formatUsdc(usdc(obs.terms?.input), locale, t) });
  if (obs.filled && obs.signal === "sell") return t("paperLab.saleQuoted", { amount: formatUsdc(usdc(obs.terms?.quotedOutput), locale, t) });
  const mark = usdc(obs.mark);
  return mark ? t("paperLab.marked", { amount: formatUsdc(mark, locale, t) }) : null;
}

function ObservationRow({ obs, assets }: { obs: PaperLabObservation; assets: Record<string, PaperLabAsset> }) {
  const { locale, t } = useI18n();
  const asset = assets[obs.asset];
  const outcome = observationOutcome(obs, t);
  const source = sourceLabel(obs.source, t);
  const amount = fillAmount(obs, locale, t);
  const research = obs.research;
  return (
    <li className="flex flex-col gap-1.5 py-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <AssetLogo asset={asset} id={obs.asset} />
        <span className="text-sm font-semibold">{asset?.ticker ?? obs.asset}</span>
        {asset?.name ? <span className="min-w-0 truncate text-xs text-muted">{asset.name}</span> : null}
        <Pill tone={outcome.tone}>{outcome.label}</Pill>
        {source ? <Pill>{source}</Pill> : null}
        {amount ? <span className="font-money text-xs tabular-nums">{amount}</span> : null}
      </div>
      {research?.rationale ? (
        <p className="flex gap-1.5 text-xs leading-relaxed text-muted">
          <SparklesIcon aria-hidden="true" className="mt-0.5 shrink-0" size={12} strokeWidth={1.8} />
          <span>{research.rationale}</span>
        </p>
      ) : null}
      {research?.tools?.length ? (
        <p className="text-[11px] text-muted-2">
          {t("paperLab.checked", { tools: research.tools.join(", ") })}
          {research.model ? ` · ${research.model}` : null}
        </p>
      ) : null}
    </li>
  );
}

export function JournalRound({ round, assets, timeZone }: { round: PaperLabRound; assets: Record<string, PaperLabAsset>; timeZone: string }) {
  const { locale, t } = useI18n();
  const observations = round.observations ?? [];
  return (
    <article className="rounded-xl border border-border bg-panel p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-baseline gap-2 text-sm font-semibold">
          {t("paperLab.review", { epoch: round.epoch })}
          <span className="text-xs font-normal text-muted">{formatDateTime(round.at, locale, timeZone)}</span>
        </p>
        <span className="flex items-center gap-2 text-xs">
          {round.method ? <Pill>{round.method}</Pill> : null}
          <span className="font-money tabular-nums">{formatUsdc(usdc(round.equityRaw), locale, t)}</span>
        </span>
      </header>
      {round.candidates?.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span>{t("paperLab.watchlist")}</span>
          {round.candidates.map((id) => (
            <span className="inline-flex items-center gap-1 rounded-full border border-border px-1.5 py-0.5 text-foreground" key={id}>
              <AssetLogo asset={assets[id]} id={id} size={16} />
              {assets[id]?.ticker ?? id}
            </span>
          ))}
        </div>
      ) : null}
      {round.screenError ? <p className="mt-2 text-xs text-warning">{t("paperLab.screenFailed")}</p> : null}
      {round.marketSwitch === "off" ? <p className="mt-2 text-xs text-muted">{switchOffReason(round.switchReading, locale, t)}</p> : null}
      {observations.length ? (
        <ul className="mt-2 divide-y divide-border/70">
          {observations.map((obs, index) => (
            <ObservationRow assets={assets} key={`${obs.asset}-${index}`} obs={obs} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-muted">{t("paperLab.nothingToReview")}</p>
      )}
    </article>
  );
}
