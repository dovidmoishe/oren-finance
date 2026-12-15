import type { MessageKey, Translate } from "@/i18n/i18n";
import type {
  PaperLabSwitchReading,
  PaperBenchmarkReport,
  PaperLabAccount,
  PaperLabObservation,
  PaperLabRound,
} from "../types/paper-lab";

/** The paper trading benchmark runs only in this pull request's preview. */
export const PAPER_LAB_PR = "142";

export function paperLabEnabled() {
  return (
    process.env.NEXT_PUBLIC_DEPLOYMENT_ENV === "preview" &&
    process.env.NEXT_PUBLIC_PREVIEW_PR_NUMBER === PAPER_LAB_PR
  );
}

/** USDC amounts arrive as integer strings with six decimals. */
export function usdc(raw: string | null | undefined): number | null {
  if (raw == null || !/^-?\d+$/.test(raw)) return null;
  return Number(raw) / 1e6;
}

export function formatUsdc(value: number | null, locale: string, t: Translate) {
  if (value === null) return t("paperLab.unknown");
  return `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} USDC`;
}

/** Cash plus marked holdings after the latest review, or null when a holding had no exit quote. */
export function accountValue(account: PaperLabAccount): number | null {
  return usdc(account.rounds.at(-1)?.equityRaw ?? null);
}

export function combinedValue(report: PaperBenchmarkReport) {
  const values = report.accounts.map(accountValue);
  const known = values.filter((v): v is number => v !== null);
  return {
    value: known.length === values.length ? known.reduce((sum, v) => sum + v, 0) : null,
    change: known.length === values.length ? known.reduce((sum, v) => sum + v, 0) - report.totalStartingUsdc : null,
    unknownAccounts: values.length - known.length,
  };
}

export interface PaperFill {
  accountId: string;
  asset: string;
  side: "buy" | "sell";
  at: string;
  usdc: number | null;
  guardExit?: "stop" | "target";
}

/** Simulated fills, newest first. A buy reports the USDC spent; a sell reports its minimum USDC received. */
export function paperFills(accounts: PaperLabAccount[]): PaperFill[] {
  const fills: PaperFill[] = [];
  for (const account of accounts) {
    for (const round of account.rounds) {
      for (const obs of round.observations ?? []) {
        if (!obs.filled || (obs.signal !== "buy" && obs.signal !== "sell")) continue;
        fills.push({
          accountId: account.accountId,
          asset: obs.asset,
          side: obs.signal,
          at: obs.terms?.receivedAt ? new Date(obs.terms.receivedAt).toISOString() : round.at,
          // long-only-v2 fills at the route's expected output, less 1 bp and the 0.01 USDC fee.
          usdc: obs.signal === "buy" ? usdc(obs.terms?.input) : usdc(obs.terms?.quotedOutput),
          ...(obs.guardExit ? { guardExit: obs.guardExit } : {}),
        });
      }
    }
  }
  return fills.sort((a, b) => b.at.localeCompare(a.at));
}

export type ObservationTone = "positive" | "negative" | "warning" | "muted" | "neutral";

const ERROR_LABELS: Record<string, MessageKey> = {
  insufficient_recent_hourly_bars: "paperLab.errors.insufficientHourly",
  insufficient_recent_daily_bars: "paperLab.errors.insufficientDaily",
  invalid_hourly_bars: "paperLab.errors.invalidHourly",
  invalid_daily_bars: "paperLab.errors.invalidDaily",
  market_data_unavailable: "paperLab.errors.marketData",
  no_tradable_variant: "paperLab.errors.noVariant",
  stale_quote: "paperLab.errors.staleQuote",
  observation_unavailable: "paperLab.errors.observation",
  spread_too_wide: "paperLab.errors.spread",
  insufficient_paper_cash: "paperLab.errors.cash",
  invalid_route_terms: "paperLab.errors.route",
  invalid_route_output: "paperLab.errors.route",
};

/** A worker error code in words; codes without a label read as their words. */
export function errorLabel(code: string, t: Translate) {
  const key = ERROR_LABELS[code];
  return key ? t(key) : code.replaceAll("_", " ");
}

const CHOSE_RULE: Record<string, MessageKey> = {
  "breakout-v1": "paperLab.outcome.choseBreakout",
  "pullback-v1": "paperLab.outcome.chosePullback",
};

/** One short outcome label per reviewed asset, most decisive first. */
export function observationOutcome(obs: PaperLabObservation, t: Translate): { label: string; tone: ObservationTone } {
  if (obs.filled && obs.signal === "buy") return { label: t("paperLab.outcome.bought"), tone: "positive" };
  if (obs.filled && obs.signal === "sell") {
    if (obs.guardExit === "stop") return { label: t("paperLab.outcome.soldStop"), tone: "negative" };
    if (obs.guardExit === "target") return { label: t("paperLab.outcome.soldTarget"), tone: "positive" };
    return { label: t("paperLab.outcome.sold"), tone: "negative" };
  }
  if (obs.error) return { label: errorLabel(obs.error, t), tone: "warning" };
  if (obs.shadow) {
    const rule = obs.research?.selected;
    if (obs.research?.error === "research_unavailable") return { label: t("paperLab.outcome.researchUnavailable"), tone: "warning" };
    return { label: t(rule && rule !== "cash" ? "paperLab.outcome.wouldBuy" : "paperLab.outcome.wouldSkip"), tone: "muted" };
  }
  if (obs.marketClosed) return { label: t("paperLab.outcome.marketClosed"), tone: "muted" };
  if (obs.repeatedBar) return { label: t("paperLab.outcome.noNewCandle"), tone: "muted" };
  if (obs.research?.error === "research_unavailable") return { label: t("paperLab.outcome.researchUnavailable"), tone: "warning" };
  const rule = obs.research?.selected;
  if (rule === "cash") return { label: t("paperLab.outcome.choseCash"), tone: "neutral" };
  if (rule) {
    const key = CHOSE_RULE[rule];
    return { label: key ? t(key) : t("paperLab.outcome.choseRule", { rule }), tone: "neutral" };
  }
  return { label: t("paperLab.outcome.held"), tone: "neutral" };
}

/** Why the market switch is off, from the numbers the scan recorded. */
export function switchOffReason(reading: PaperLabSwitchReading | undefined, locale: string, t: Translate) {
  if (!reading) return t("paperLab.switch.unread");
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 2 });
  const reasons: string[] = [];
  if (reading.indexClose === null || reading.indexAverage === null) reasons.push(t("paperLab.switch.indexUnavailable"));
  else if (reading.indexClose < reading.indexAverage)
    reasons.push(
      t("paperLab.switch.indexBelow", {
        close: number(reading.indexClose),
        days: reading.indexAverageDays,
        average: number(reading.indexAverage),
      }),
    );
  if (reading.breadthPct === null) reasons.push(t("paperLab.switch.breadthUnavailable"));
  else if (reading.breadthPct < reading.minBreadthPct)
    reasons.push(t("paperLab.switch.breadthBelow", { breadth: number(reading.breadthPct), min: reading.minBreadthPct }));
  const turnsOn =
    reading.minBreadthPct > 0
      ? t("paperLab.switch.turnsOnBoth", { days: reading.indexAverageDays, min: reading.minBreadthPct })
      : t("paperLab.switch.turnsOnIndex", { days: reading.indexAverageDays });
  return t("paperLab.switch.off", { reasons: reasons.join("; ") || t("paperLab.switch.notMet"), turnsOn });
}

/** A review with nothing to read: no fills, no model research and no error worth checking. */
export function isQuietRound(round: PaperLabRound) {
  const observations = round.observations ?? [];
  return (
    !round.screenError &&
    round.marketSwitch !== "off" &&
    observations.every((obs) => !obs.filled && !obs.research?.rationale && (obs.marketClosed || obs.repeatedBar))
  );
}

export function sourceLabel(source: PaperLabObservation["source"], t: Translate) {
  if (source === "stock") return t("paperLab.stockData");
  if (source === "token") return t("paperLab.tokenData");
  return null;
}
