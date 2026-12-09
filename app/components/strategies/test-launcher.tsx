"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, FlaskConicalIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, cn, formatDate } from "@/components/ui";
import { useStartStrategyTest, useStrategyTestsQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { TEST_FUNDS, TEST_STATUS_LABEL, formatUsd, type ParamValue } from "@/lib/strategies";
import { FormErrors, Pill, Section } from "./parts";

const field = "w-full rounded-xl border border-border bg-panel px-3 py-2 text-sm tabular-nums outline-none focus-visible:border-foreground/40";

/** Errors for the starting paper money of a test. */
export function fundsErrors(funds: number, message: string) {
  return Number.isFinite(funds) && funds >= TEST_FUNDS.min && funds <= TEST_FUNDS.max ? [] : [message];
}

/**
 * "Test on the last 2 weeks": the starting paper money, then a test of the
 * settings chosen above. Opens the test's page, which follows it to the end.
 */
export function TestLauncher({ versionId, params, assets, paramErrors }: {
  versionId: string;
  params: Record<string, ParamValue>;
  assets: string[];
  paramErrors: string[];
}) {
  const router = useRouter();
  const { locale, t } = useI18n();
  const auth = useOrenAuth();
  const userId = auth.authenticated ? auth.userId : undefined;
  const start = useStartStrategyTest(userId, versionId, auth.getAccessToken);
  const tests = useStrategyTestsQuery(userId, auth.getAccessToken);
  const [funds, setFunds] = useState<number>(TEST_FUNDS.default);
  const [opening, setOpening] = useState(false);

  const errors = [
    ...paramErrors,
    ...fundsErrors(funds, t("strategies.detail.testFundsError", { min: formatUsd(TEST_FUNDS.min, locale), max: formatUsd(TEST_FUNDS.max, locale) })),
  ];
  const busy = start.isPending || opening;
  const failed = start.error ? start.error.message || t("strategies.detail.testFailed") : null;
  const recent = (tests.data ?? []).filter((x) => x.versionId === versionId).slice(0, 5);

  function run() {
    if (errors.length || busy) return;
    start.mutate(
      { startingUsd: funds, params, assets },
      {
        onSuccess: (test) => {
          setOpening(true);
          router.push(`/app/strategies/tests/${test.id}`);
        },
      },
    );
  }

  return (
    <Section title={t("strategies.detail.testTitle")}>
      <p className="text-sm text-muted">{t("strategies.detail.testIntro")}</p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block sm:w-56" htmlFor="test-funds">
          <span className="text-xs text-muted">{t("strategies.detail.testFunds")}</span>
          <div className="mt-1 flex items-center gap-2">
            <input
              id="test-funds"
              className={field}
              disabled={busy}
              inputMode="decimal"
              max={TEST_FUNDS.max}
              min={TEST_FUNDS.min}
              step={100}
              type="number"
              value={Number.isFinite(funds) ? funds : ""}
              onChange={(e) => setFunds(e.target.value === "" ? Number.NaN : Number(e.target.value))}
            />
            <span className="shrink-0 text-xs text-muted">USD</span>
          </div>
        </label>
        <Button disabled={busy || errors.length > 0} onClick={run} variant="secondary">
          <FlaskConicalIcon className="size-4" aria-hidden />
          {busy ? t("strategies.detail.testStarting") : t("strategies.detail.testStart")}
        </Button>
      </div>
      <div className="mt-2 space-y-1">
        <FormErrors errors={failed ? [...errors, failed] : errors} />
        <p className="text-xs text-muted">{t("strategies.detail.testsPerDay")}</p>
      </div>

      {recent.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-muted">{t("strategies.detail.recentTests")}</p>
          <ul className="mt-1 divide-y divide-border">
            {recent.map((x) => (
              <li key={x.id}>
                <Link href={`/app/strategies/tests/${x.id}`} className={cn("flex items-center gap-2 py-2 text-sm transition-colors hover:text-foreground/80", "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20")}>
                  <span className="text-muted tabular-nums">{formatDate(x.createdAt, locale)}</span>
                  <Pill tone={x.status === "failed" ? "warning" : "muted"}>{t(TEST_STATUS_LABEL[x.status])}</Pill>
                  {x.endUsd !== null && x.buyAndHoldEndUsd !== null && (
                    <span className="min-w-0 flex-1 truncate tabular-nums">
                      {t("strategies.test.rulesLine", { value: formatUsd(x.endUsd, locale) })} · {t("strategies.test.holdLine", { assets: x.assets.join(", "), value: formatUsd(x.buyAndHoldEndUsd, locale) })}
                    </span>
                  )}
                  <ChevronRightIcon className="ml-auto size-4 text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
