"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, FlaskConicalIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, formatDate } from "@/components/ui";
import { useStartStrategyTest, useStrategyTestsQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { TEST_FUNDS, TEST_STATUS_LABEL, formatUsd, type ParamValue } from "@/lib/strategies";
import { Pill } from "./parts";

/** Errors for the starting paper money of a test. */
export function fundsErrors(funds: number, message: string) {
  return Number.isFinite(funds) && funds >= TEST_FUNDS.min && funds <= TEST_FUNDS.max ? [] : [message];
}

/**
 * Starts a test of the chosen settings on the last 2 weeks and opens its page,
 * which follows it to the end. `errors` are the params and funds problems
 * the page already shows next to its actions.
 */
export function useTestLauncher(versionId: string) {
  const router = useRouter();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const start = useStartStrategyTest(userId, versionId, auth.getAccessToken);
  const [opening, setOpening] = useState(false);
  return {
    busy: start.isPending || opening,
    error: start.error,
    run(body: { startingUsd: number; params: Record<string, ParamValue>; assets: string[] }) {
      start.mutate(body, {
        onSuccess: (test) => {
          setOpening(true);
          router.push(`/app/strategies/tests/${test.id}`);
        },
      });
    },
  };
}

export function TestButton({ busy, disabled, onClick }: { busy: boolean; disabled: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Button disabled={busy || disabled} onClick={onClick} variant="secondary">
      <FlaskConicalIcon className="size-4" aria-hidden />
      {busy ? t("strategies.detail.testStarting") : t("strategies.detail.testStart")}
    </Button>
  );
}

/** This version's last few tests, newest first; `empty` when it has none. */
export function RecentTests({ versionId, empty = null }: { versionId: string; empty?: React.ReactNode }) {
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const tests = useStrategyTestsQuery(auth.authenticated ? auth.userId : undefined, auth.getAccessToken);
  const recent = (tests.data ?? []).filter((x) => x.versionId === versionId).slice(0, 5);
  if (!recent.length) return empty;
  return (
    <ul className="divide-y divide-border">
      {recent.map((x) => (
        <li key={x.id}>
          <Link href={`/app/strategies/tests/${x.id}`} className="flex items-center gap-2 py-2.5 text-sm transition-colors hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20">
            <span className="text-muted tabular-nums">{formatDate(x.createdAt, locale)}</span>
            <Pill tone={x.status === "failed" ? "warning" : "muted"}>{t(TEST_STATUS_LABEL[x.status])}</Pill>
            {x.endUsd !== null && x.buyAndHoldEndUsd !== null && (
              <span className="min-w-0 flex-1 truncate tabular-nums">
                {t("strategies.test.rulesLine", { value: formatUsd(x.endUsd, locale) })} · {t("strategies.test.holdLine", { assets: x.assets.join(", "), value: formatUsd(x.buyAndHoldEndUsd, locale) })}
              </span>
            )}
            <ChevronRightIcon className="ml-auto size-4 shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
