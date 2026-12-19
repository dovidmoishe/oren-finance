import { button, card, inlineNotice } from "./control-styles";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
} from "lucide-react";
import { changeLabel, missingValue, readable } from "./model";

export function Icon({
  icon: Glyph,
  size = 18,
}: {
  icon: LucideIcon;
  size?: number;
}) {
  return <Glyph size={size} strokeWidth={1.6} aria-hidden="true" />;
}

/** A page's headline, one sentence under it, and its controls on the right. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-2">
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-[28px] leading-tight font-medium tracking-[-0.04em] text-balance mobile:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 text-[15px] leading-relaxed text-pretty text-muted">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}

/** A card with a title row. The second and last surface level on a page. */
export function Panel({
  title,
  description,
  action,
  children,
  className = "",
  dimmed = false,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  dimmed?: boolean;
}) {
  return (
    <section
      className={`${card} flex flex-col transition-opacity ${dimmed ? "opacity-60" : ""} ${className}`}
    >
      <div className="flex items-start justify-between gap-3 px-5 pt-4.5 pb-3.5">
        <div className="min-w-0">
          <h2 className="text-[15px] leading-6 font-medium tracking-[-0.01em]">
            {title}
          </h2>
          {description && (
            <p className="text-[13px] leading-5 text-muted">{description}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** A row of figures in one card, split by hairlines. A stat is a number and a label. */
export function StatStrip({
  children,
  dimmed = false,
}: {
  children: ReactNode;
  dimmed?: boolean;
}) {
  return (
    <section
      className={`${card} grid grid-cols-2 transition-opacity min-[1101px]:auto-cols-fr min-[1101px]:grid-flow-col min-[1101px]:grid-cols-none [&>*]:border-border max-[1100px]:[&>*:nth-child(2n)]:border-l max-[1100px]:[&>*:nth-child(n+3)]:border-t min-[1101px]:[&>*+*]:border-l ${dimmed ? "opacity-60" : ""}`}
    >
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  detail,
  loading = false,
  title,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  loading?: boolean;
  title?: string;
}) {
  return (
    <div className="min-w-0 px-5 py-4.5 mobile:px-4" aria-busy={loading || undefined}>
      <p className="truncate text-[13px] text-muted">{label}</p>
      {loading ? (
        <span
          className="mt-2 block h-8 w-24 rounded-lg bg-panel motion-safe:animate-pulse"
          aria-hidden="true"
        />
      ) : (
        <p
          className={`mt-1 truncate font-money text-[30px] leading-tight font-medium tracking-[-0.03em] tabular-nums mobile:text-2xl ${value === missingValue ? "text-muted" : ""}`}
          title={title}
        >
          {value}
        </p>
      )}
      <div className="mt-1 min-h-5 text-[13px] leading-5 text-muted">
        {loading ? null : detail}
      </div>
    </div>
  );
}

/** A change from the previous period of the same length. Ink, not green or red. */
export function Delta({
  ratio,
  days,
}: {
  ratio: number | null;
  days: number;
}) {
  if (ratio == null) return <span>Nothing to compare before</span>;
  if (Math.round(ratio * 100) === 0)
    return <span>Same as the {days} days before</span>;
  const Arrow = ratio >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <span className="inline-flex items-center gap-0.5 font-medium text-foreground">
        <Arrow size={14} strokeWidth={2} aria-hidden="true" />
        <span className="sr-only">{ratio >= 0 ? "Up" : "Down"}</span>
        {changeLabel(ratio)}
      </span>
      vs the {days} days before
    </span>
  );
}

type Tone = "good" | "bad" | "wait" | "neutral";
const dotTones: Record<Tone, string> = {
  good: "bg-success",
  bad: "bg-error",
  wait: "bg-warning",
  neutral: "bg-border-strong",
};
/** A state as a dot and its name. */
export function StatusDot({
  tone,
  children,
}: {
  tone: Tone;
  children: ReactNode;
}) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap first-letter:uppercase">
      <span
        className={`size-1.5 shrink-0 rounded-full ${dotTones[tone]}`}
        aria-hidden="true"
      />
      <span className="first-letter:uppercase">{children}</span>
    </span>
  );
}
export function Status({ value }: { value: string }) {
  const tone: Tone = ["confirmed", "active", "exact"].includes(value)
    ? "good"
    : ["failed", "revoked"].includes(value)
      ? "bad"
      : ["no data"].includes(value)
        ? "neutral"
        : "wait";
  return <StatusDot tone={tone}>{readable(value)}</StatusDot>;
}

/** A quiet label for an identifier-like value: a scope, a permission, a gateway. */
export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-md bg-panel px-1.5 py-0.5 text-[13px] leading-5 whitespace-nowrap text-muted">
      {children}
    </span>
  );
}

export function Empty({
  title = "Nothing in these dates",
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="grid flex-1 content-center justify-items-center gap-1 px-5 py-12 text-center">
      <p className="text-[15px] font-medium">{title}</p>
      <p className="max-w-sm text-[13px] leading-relaxed text-muted">
        {children || "Try a longer date range."}
      </p>
    </div>
  );
}
export function ErrorState({
  error,
  retry,
  className = "",
}: {
  error: Error;
  retry?: () => void;
  className?: string;
}) {
  return (
    <div
      className={`${inlineNotice} items-center! border border-border bg-surface ${className}`}
      role="alert"
    >
      <Icon icon={CircleAlert} />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground!">
          We couldn’t load this view
        </p>
        <p>{error.message}</p>
      </div>
      {retry && (
        <button className={button} onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div
      className="grid flex-1 content-center gap-3 px-5 py-8"
      role="status"
      aria-label={label}
    >
      {[0.9, 0.7, 0.8].map((width) => (
        <span
          key={width}
          className="block h-3 rounded-full bg-panel motion-safe:animate-pulse"
          style={{ width: `${width * 100}%` }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}
export function PermissionDenied({ permission }: { permission: string }) {
  return (
    <section className={card}>
      <Empty title="This section isn’t part of your access">
        Ask your master admin for {permission}. Your other sections are still
        available.
      </Empty>
    </section>
  );
}

/** Previous and next for a paginated list. */
export function Pager({
  page,
  hasNext,
  busy,
  onPage,
  children,
}: {
  page: number;
  hasNext: boolean;
  busy: boolean;
  onPage: (page: number) => void;
  children?: ReactNode;
}) {
  return (
    <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-3 text-[13px] text-muted">
      <span className="min-w-0 flex-1">{children ?? `Page ${page}`}</span>
      <div className="flex gap-2">
        <button
          className={button}
          disabled={page === 1 || busy}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <Icon icon={ArrowLeft} size={15} />
        </button>
        <button
          className={button}
          disabled={!hasNext || busy}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <Icon icon={ArrowRight} size={15} />
        </button>
      </div>
    </div>
  );
}

export function DateTime({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted">{missingValue}</span>;
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
    return <span className="text-muted">{missingValue}</span>;
  return (
    <time dateTime={value} className="whitespace-nowrap">
      {new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Africa/Lagos",
      }).format(date)}{" "}
      <span className="text-muted">WAT</span>
    </time>
  );
}

/** A monospace identifier, shortened, with the whole value on hover. */
export function Identifier({
  value,
  short,
}: {
  value: string | null;
  short: string;
}) {
  return (
    <span
      className="inline-block max-w-56 truncate align-middle font-mono text-[13px] text-muted"
      title={value ?? undefined}
    >
      {short}
    </span>
  );
}

export interface RankedRow {
  key: string;
  label: ReactNode;
  value: number;
  /** The share shown on the right, already worked out against its whole. */
  share: number | null;
  muted?: boolean;
}
/**
 * Ranked rows, largest first, each with a bar behind it sized against the
 * largest row: name on the left, the count and its share on the right.
 */
export function RankedList({
  rows,
  unit,
  label,
}: {
  rows: RankedRow[];
  unit: string;
  label: string;
}) {
  const largest = Math.max(1, ...rows.map((row) => row.value));
  return (
    <ol className="grid gap-1 px-3 pb-3" aria-label={label}>
      {rows.map((row) => (
        <li
          key={row.key}
          className={`relative grid min-w-0 grid-cols-[minmax(0,1fr)_auto_3.5rem] items-center gap-3 overflow-hidden rounded-lg px-2.5 py-2 text-[13px] ${row.muted ? "text-muted" : ""}`}
        >
          <span
            className={`absolute inset-y-0 left-0 rounded-lg ${row.muted ? "bg-panel" : "bg-bar"}`}
            style={{ width: `${Math.max(1, (row.value / largest) * 100)}%` }}
            aria-hidden="true"
          />
          <span className="relative flex min-w-0 items-center gap-2.5">
            {row.label}
          </span>
          <span className="relative font-money tabular-nums">
            {row.value.toLocaleString("en-US")}
            <span className="sr-only"> {unit}</span>
          </span>
          <span className="relative text-right font-money text-muted tabular-nums">
            {row.share == null
              ? missingValue
              : `${(row.share * 100).toFixed(1)}%`}
          </span>
        </li>
      ))}
    </ol>
  );
}
