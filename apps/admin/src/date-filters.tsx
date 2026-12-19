import {
  dateField,
  iconButton,
  inlineNotice,
  primaryButton,
  segment,
  segmentGroup,
  selectButton,
} from "./control-styles";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronDown, RefreshCw } from "lucide-react";
import { useReport } from "./state";
import {
  activePreset,
  initialRange,
  rangeLabel,
  rangePresets,
  validRange,
} from "./model";
import { Icon } from "./ui";

const zones = [
  { value: "Africa/Lagos", label: "WAT", title: "Lagos days (WAT)" },
  { value: "UTC", label: "UTC", title: "UTC days" },
];

/**
 * The date range as one button. Its panel lists presets as rows, with a check
 * on the selected one, and keeps the custom range below a hairline.
 */
function DateRangePicker({ timezone }: { timezone: string }) {
  const state = useReport();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(state.from);
  const [to, setTo] = useState(state.to);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const preset = activePreset(state.from, state.to, timezone);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      // A pointer event's target is a DOM node.
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    // The selected preset, or the first when the range is custom.
    const presets = root.current?.querySelectorAll<HTMLButtonElement>(
      "[data-preset]",
    );
    (
      [...(presets ?? [])].find(
        (item) => item.getAttribute("aria-pressed") === "true",
      ) ?? presets?.[0]
    )?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  function toggle() {
    if (!open) {
      setFrom(state.from);
      setTo(state.to);
      setError("");
    }
    setOpen((value) => !value);
  }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validRange(from, to)) {
      setError("End on or after the start, at most 366 days later.");
      return;
    }
    state.update({ from, to });
    close();
  }
  return (
    <div className="relative max-w-full" ref={root}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panel : undefined}
        className={selectButton}
        onClick={toggle}
      >
        <span className="text-muted">
          <Icon icon={CalendarDays} size={16} />
        </span>
        <span className="truncate">
          {preset ? `Last ${preset} days` : rangeLabel(state.from, state.to)}
        </span>
        <span
          className={`text-muted transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        >
          <Icon icon={ChevronDown} size={14} />
        </span>
      </button>
      {open && (
        <div
          id={panel}
          role="dialog"
          aria-label="Choose dates"
          className="absolute top-full right-0 z-30 mt-2 w-[19rem] max-w-[calc(100vw-2rem)] rounded-2xl bg-surface p-1.5 shadow-pop mobile:right-auto mobile:left-0"
        >
          <div className="grid gap-0.5">
            {rangePresets.map((days) => {
              const range = initialRange(timezone, new Date(), days);
              return (
                <button
                  key={days}
                  type="button"
                  data-preset
                  aria-pressed={preset === days}
                  className="flex h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] transition-colors hover:bg-panel focus-visible:bg-panel pointer-coarse:h-11"
                  onClick={() => {
                    state.update(range);
                    close();
                  }}
                >
                  <span className="grid size-4 shrink-0 place-items-center text-brand">
                    {preset === days && (
                      <Check size={16} strokeWidth={2.5} aria-hidden="true" />
                    )}
                  </span>
                  <span className="flex-1 font-medium">Last {days} days</span>
                  <span className="text-muted">
                    {rangeLabel(range.from, range.to)}
                  </span>
                </button>
              );
            })}
          </div>
          <form
            className="mt-1.5 grid gap-2.5 border-t border-border px-2.5 pt-3 pb-1.5"
            onSubmit={apply}
          >
            <span className="text-[13px] font-medium">Custom range</span>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-[13px] text-muted">
                From
                <input
                  className={dateField}
                  type="date"
                  value={from}
                  onChange={(event) => setFrom(event.target.value)}
                />
              </label>
              <label className="grid gap-1 text-[13px] text-muted">
                To
                <input
                  className={dateField}
                  type="date"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                />
              </label>
            </div>
            {error && (
              <p className="text-[13px] text-error" role="alert">
                {error}
              </p>
            )}
            <button className={`${primaryButton} w-full`} type="submit">
              Apply dates
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** The report filters, for a page header: the date range, then the timezone. */
export function DateFilters({ utcOnly = false }: { utcOnly?: boolean }) {
  const state = useReport();
  const client = useQueryClient();
  const timezone = utcOnly ? "UTC" : state.timezone;
  return (
    <>
      <button
        className={iconButton}
        aria-label="Refresh"
        title="Refresh"
        onClick={() => void client.invalidateQueries()}
      >
        <Icon icon={RefreshCw} size={16} />
      </button>
      {utcOnly ? (
        <span
          className="inline-flex h-9 items-center px-1 text-[13px] text-muted"
          title="This report counts UTC days"
        >
          UTC days
        </span>
      ) : (
        <div className={segmentGroup} role="group" aria-label="Report timezone">
          {zones.map((zone) => (
            <button
              key={zone.value}
              type="button"
              aria-pressed={state.timezone === zone.value}
              title={zone.title}
              className={segment(state.timezone === zone.value)}
              onClick={() => state.update({ timezone: zone.value })}
            >
              {zone.label}
            </button>
          ))}
        </div>
      )}
      <DateRangePicker timezone={timezone} />
    </>
  );
}

/** Shown in place of a report while the custom dates can't be used. */
export function InvalidRange() {
  return (
    <p className={inlineNotice} role="alert">
      Choose valid dates, with the end after the start, spanning at most 366
      days.
    </p>
  );
}
