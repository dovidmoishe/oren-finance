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

export function formatUsdc(value: number | null, locale: string) {
  if (value === null) return "Unknown";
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

const ERROR_LABELS: Record<string, string> = {
  insufficient_recent_hourly_bars: "Missing recent hourly candles",
  insufficient_recent_daily_bars: "Missing recent daily candles",
  invalid_hourly_bars: "Invalid hourly candles",
  invalid_daily_bars: "Invalid daily candles",
  market_data_unavailable: "Market data unavailable",
  no_tradable_variant: "No tradable token",
  stale_quote: "Quote too old to fill",
  observation_unavailable: "Review unavailable",
  spread_too_wide: "Spread too wide to enter",
  insufficient_paper_cash: "Not enough cash",
  invalid_route_terms: "No valid route",
  invalid_route_output: "No valid route",
};

export function errorLabel(code: string) {
  return ERROR_LABELS[code] ?? code.replaceAll("_", " ");
}

const RULE_LABELS: Record<string, string> = {
  "breakout-v1": "breakout",
  "pullback-v1": "pullback",
  cash: "cash",
};

/** One short outcome label per reviewed asset, most decisive first. */
export function observationOutcome(obs: PaperLabObservation): { label: string; tone: ObservationTone } {
  if (obs.filled && obs.signal === "buy") return { label: "Bought", tone: "positive" };
  if (obs.filled && obs.signal === "sell") {
    if (obs.guardExit === "stop") return { label: "Sold · stop hit", tone: "negative" };
    if (obs.guardExit === "target") return { label: "Sold · target hit", tone: "positive" };
    return { label: "Sold", tone: "negative" };
  }
  if (obs.error) return { label: errorLabel(obs.error), tone: "warning" };
  if (obs.shadow) {
    const rule = obs.research?.selected;
    if (obs.research?.error === "research_unavailable") return { label: "Research unavailable", tone: "warning" };
    return { label: rule && rule !== "cash" ? "Would buy · switch off" : "Would skip · switch off", tone: "muted" };
  }
  if (obs.marketClosed) return { label: "US market closed", tone: "muted" };
  if (obs.repeatedBar) return { label: "No new candle", tone: "muted" };
  if (obs.research?.error === "research_unavailable") return { label: "Research unavailable", tone: "warning" };
  const rule = obs.research?.selected;
  if (rule) return { label: rule === "cash" ? "Chose cash" : `Chose ${RULE_LABELS[rule] ?? rule} · held`, tone: "neutral" };
  return { label: "Held", tone: "neutral" };
}

/** Why the market switch is off, from the numbers the scan recorded. */
export function switchOffReason(reading: PaperLabSwitchReading | undefined, locale: string) {
  if (!reading) return "Market switch off: QQQ is below its 50-day average or fewer than half the stocks are trending up, so no new entries.";
  const number = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 2 });
  const reasons: string[] = [];
  if (reading.indexClose === null || reading.indexAverage === null) reasons.push("QQQ's average is unavailable");
  else if (reading.indexClose < reading.indexAverage)
    reasons.push(`QQQ closed at ${number(reading.indexClose)}, below its ${reading.indexAverageDays}-day average of ${number(reading.indexAverage)}`);
  if (reading.breadthPct === null) reasons.push("market breadth is unavailable");
  else if (reading.breadthPct < reading.minBreadthPct)
    reasons.push(`${number(reading.breadthPct)}% of stocks are above their 20-day average, under the ${reading.minBreadthPct}% needed`);
  const turnsOn =
    reading.minBreadthPct > 0
      ? `QQQ closes above its ${reading.indexAverageDays}-day average and at least ${reading.minBreadthPct}% of stocks are above their 20-day average`
      : `QQQ closes above its ${reading.indexAverageDays}-day average`;
  return `Market switch off: ${reasons.join("; ") || "its conditions are not met"}. No new entries until ${turnsOn}.`;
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

export function sourceLabel(source: PaperLabObservation["source"]) {
  if (source === "stock") return "Stock data";
  if (source === "token") return "Token data";
  return null;
}
