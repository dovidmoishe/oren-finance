import { Sparkles } from "lucide-react";
import { cn } from "@/components/ui/utils";

/**
 * The way into Oren Wrapped: a pill with a slowly turning golden-hour ring. A plain link,
 * not next/link: /wrapped runs its own sign-in, and a client-side move between it and /app
 * would start a second one.
 *
 * `compact` shows the sparkle alone (a collapsed sidebar); its label stays for screen
 * readers and as a tooltip.
 */
export function WrappedButton({ className, compact = false, label = "Wrapped 2026", phoneLabel, onNavigate }: {
  className?: string;
  compact?: boolean;
  label?: string;
  /** A shorter label for phones (640px and below), where the header is tight. */
  phoneLabel?: string;
  onNavigate?: () => void;
}) {
  return (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- A full page load on purpose; see above.
    <a
      aria-label={compact || phoneLabel ? label : undefined}
      className={cn(
        "wrapped-shine inline-flex items-center justify-center gap-2 rounded-full font-medium tracking-[-0.01em] text-foreground transition-transform duration-200 ease-out hover:-translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:scale-[.97] motion-reduce:transition-none",
        compact ? "size-11" : "h-9 px-3.5 text-[13px]",
        className,
      )}
      href="/wrapped"
      onClick={onNavigate}
      title={compact ? label : undefined}
    >
      <Sparkles aria-hidden className="size-4 shrink-0 text-[#c08a3e]" strokeWidth={1.75} />
      {compact ? null : phoneLabel ? (
        <>
          <span className="whitespace-nowrap at-most-640:hidden">{label}</span>
          <span aria-hidden className="hidden whitespace-nowrap at-most-640:inline">{phoneLabel}</span>
        </>
      ) : (
        <span className="whitespace-nowrap">{label}</span>
      )}
    </a>
  );
}
