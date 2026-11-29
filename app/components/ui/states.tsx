import {
  CircleAlert as CircleAlertIcon,
  Inbox as InboxIcon,
} from "lucide-react";

import { OrenLogo } from "@/components/brand/oren-logo";
import { Button } from "./button";
import { cn } from "./utils";
import { T } from "@/i18n/t";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-[20px] bg-panel-subtle", className)} />;
}

export function EmptyState({
  title,
  description,
  action,
  className,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-h-52 flex-col items-center justify-center rounded-[24px] border border-dashed border-border bg-panel p-8 text-center shadow-[0_18px_60px_rgb(18_15_11/0.04)]", className)}>
      {icon ?? <InboxIcon className="mb-3 text-muted" color="currentColor" size={24} strokeWidth={1.8} />}
      <h3 className="font-display text-base font-semibold">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
}: {
  title?: React.ReactNode;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-[20px] border border-error-border bg-error-surface p-4 text-sm text-error">
      <div className="flex gap-3">
        <CircleAlertIcon className="mt-0.5 shrink-0" color="currentColor" size={16} strokeWidth={1.8} />
        <div>
          <p className="font-medium">{title ?? <T k="common.somethingWrong" />}</p>
          {description ? <p className="mt-1 text-error">{description}</p> : null}
          {onRetry ? (
            <Button className="mt-3" onClick={onRetry} size="sm" variant="secondary">
              <T k="common.retry" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** The mascot works while Oren loads, so every loading state reads as the agent at work. */
export function LoadingState({ label }: { label?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted" role="status">
      <OrenLogo className="shrink-0" size={20} state="processing" />
      {label ?? <T k="common.loading" />}
    </div>
  );
}
