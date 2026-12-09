export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/** Shown wherever an amount is missing or failed to load. Unknown is never zero. */
export const MISSING_VALUE = "—";

type Amount = number | null | undefined;

function isAmount(value: Amount): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

const formatters = new Map<string, Intl.NumberFormat>();

/** Intl.NumberFormat is costly to build; reuse one per locale and option set. */
function numberFormat(locale: string, options: Intl.NumberFormatOptions) {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = formatters.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, options);
    formatters.set(key, format);
  }
  return format;
}

function format(value: Amount, locale: string, options: Intl.NumberFormatOptions) {
  return isAmount(value) ? numberFormat(locale, options).format(value) : MISSING_VALUE;
}

/** USD amount written with the active language's grouping and decimal marks. Missing amounts render as "—". */
export function formatCurrency(value: Amount, locale: string, maximumFractionDigits = 2) {
  return format(value, locale, { style: "currency", currency: "USD", maximumFractionDigits });
}

/** Compact USD ("$1.2K"), still using the active language's grouping. Missing amounts render as "—". */
export function formatCompactCurrency(value: Amount, locale: string, maximumFractionDigits = 2) {
  return format(value, locale, { style: "currency", currency: "USD", maximumFractionDigits, notation: "compact" });
}

/** USD with an explicit sign for gains and losses ("+$12.00", "-$3.00", "$0.00"). */
export function formatSignedCurrency(
  value: Amount,
  locale: string,
  { compact = false, maximumFractionDigits = compact ? 1 : undefined }: { compact?: boolean; maximumFractionDigits?: number } = {},
) {
  return format(value, locale, {
    style: "currency",
    currency: "USD",
    signDisplay: "exceptZero",
    ...(compact ? { notation: "compact" } : {}),
    ...(maximumFractionDigits === undefined ? {} : { maximumFractionDigits }),
  });
}

export function formatNumber(value: Amount, locale: string, maximumFractionDigits = 4) {
  return format(value, locale, { maximumFractionDigits });
}

/** Compact count ("1.2K", or "1.2 thousand" with `long`). */
export function formatCompactNumber(
  value: Amount,
  locale: string,
  { maximumFractionDigits = 1, long = false }: { maximumFractionDigits?: number; long?: boolean } = {},
) {
  return format(value, locale, { notation: "compact", maximumFractionDigits, ...(long ? { compactDisplay: "long" } : {}) });
}

/**
 * USD with the amount in words ("$1.2 billion"), for plain-language summaries.
 * The currency symbol sits where the locale puts it ("1,2 Milliarden $").
 */
export function formatCurrencyWords(value: Amount, locale: string, maximumFractionDigits = 2) {
  if (!isAmount(value)) return MISSING_VALUE;
  const words = formatCompactNumber(Math.abs(value), locale, { maximumFractionDigits, long: true });
  return numberFormat(locale, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 })
    .formatToParts(value < 0 ? -0 : 0)
    .map((part) => (part.type === "integer" ? words : part.value))
    .join("");
}

/** A percentage given in percent units (12.5 → "+12.50%"). Missing values render as "—". */
export function formatPercent(value: Amount, locale: string, showSign = true) {
  if (!isAmount(value)) return MISSING_VALUE;
  const body = numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value));
  const sign = value < 0 ? "-" : showSign ? "+" : "";
  return `${sign}${body}%`;
}

/**
 * A percentage given in percent units, written by Intl with its locale's percent
 * sign and spacing, and a sign except for zero (12.5 → "+12.5%").
 */
export function formatSignedPercent(
  value: Amount,
  locale: string,
  { minimumFractionDigits = 0, maximumFractionDigits = 2 }: { minimumFractionDigits?: number; maximumFractionDigits?: number } = {},
) {
  return isAmount(value)
    ? numberFormat(locale, { style: "percent", minimumFractionDigits, maximumFractionDigits, signDisplay: "exceptZero" }).format(value / 100)
    : MISSING_VALUE;
}

/** A ratio (0.125 → "12.5%") written with the locale's percent style. */
export function formatRatioPercent(value: Amount, locale: string, maximumFractionDigits = 1) {
  return format(value, locale, { style: "percent", maximumFractionDigits });
}

/** A plain unit amount ("3 days") in the locale's long unit style. */
export function formatUnit(value: Amount, locale: string, unit: string) {
  return format(value, locale, { style: "unit", unit, unitDisplay: "long" });
}

/**
 * Calendar dates (`YYYY-MM-DD`) stay on that UTC day. Timestamps use `timeZone`,
 * which the request config shares between server and client.
 * `month` is "short" (Mar 15, 2026) unless a page asks for the long form.
 */
export function formatDate(
  value: string | undefined,
  locale: string,
  timeZone = "UTC",
  missing = "Not updated",
  { month = "short" }: { month?: "short" | "long" } = {},
) {
  if (!value) return missing;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return missing;
  return new Intl.DateTimeFormat(locale, {
    month,
    day: "numeric",
    year: "numeric",
    timeZone: dateOnly ? "UTC" : timeZone,
  }).format(date);
}

export function formatDateTime(value: string | number | Date | undefined, locale: string, timeZone = "UTC", missing = "Unknown") {
  if (value == null || value === "") return missing;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return missing;
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(date);
}

export function formatRelativeTime(
  value: string | undefined,
  locale: string,
  labels: { justNow?: string; unknown?: string } = {},
) {
  const unknown = labels.unknown ?? "Unknown";
  if (!value) return unknown;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return unknown;
  const diffMs = date.getTime() - Date.now();
  const absMs = Math.abs(diffMs);
  if (absMs < 60_000) return labels.justNow ?? "just now";
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, ms] of units) {
    if (absMs >= ms) return rtf.format(Math.round(diffMs / ms), unit);
  }
  return labels.justNow ?? "just now";
}

export function formatMonth(month: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}

/** Sunday-first short weekday names. 2023-01-01 was a Sunday. */
export function weekdayLabels(locale: string) {
  const format = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, day) => format.format(new Date(Date.UTC(2023, 0, 1 + day))));
}
