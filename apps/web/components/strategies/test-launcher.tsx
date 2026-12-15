"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRightIcon, FlaskConicalIcon } from "lucide-react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button, formatDate } from "@/components/ui";
import { PillSwitch } from "@/components/ui/pill-switch";
import { useStartStrategyTest, useStrategyTestsQuery } from "@/hooks/queries/strategies";
import { useI18n } from "@/i18n/i18n";
import { CUSTOM_PERIOD, TEST_FUNDS, TEST_STATUS_LABEL, formatUsd, testWindowBody, type ParamValue, type PriceMode, type TestPeriodOption, type TestWindow } from "@/lib/strategies";
import { agentTestHref } from "@/lib/agent-routes";
import { Pill } from "./parts";

/** Errors for the starting paper money of a test. */
export function fundsErrors(funds: number, message: string) {
  return Number.isFinite(funds) && funds >= TEST_FUNDS.min && funds <= TEST_FUNDS.max ? [] : [message];
}

/**
 * Starts a test of the chosen settings over the chosen window and opens its
 * page, which follows it to the end.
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
    run(body: { priceMode: PriceMode; startingUsd: number; params: Record<string, ParamValue>; assets: string[] }, window: TestWindow) {
      const range = testWindowBody(window);
      if (!range) return;
      start.mutate({ ...body, ...range }, {
        onSuccess: (test) => {
          setOpening(true);
          router.push(agentTestHref(test.id));
        },
      });
    },
  };
}

/** Errors for the chosen window: custom dates need a start on or before the end. */
export function windowErrors(window: TestWindow, message: string) {
  return testWindowBody(window) ? [] : [message];
}

/** The test window: the periods the API serves, or two dates when Custom is chosen. */
export function TestPeriodPicker({ periods, value, onChange }: { periods: TestPeriodOption[]; value: TestWindow; onChange: (next: TestWindow) => void }) {
  const { t } = useI18n();
  const today = new Date().toISOString().slice(0, 10);
  const input = "h-9 w-full min-w-0 rounded-lg border border-border bg-panel px-3 text-sm outline-none focus-visible:outline-2 focus-visible:outline-focus";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">{t("strategies.detail.testPeriod")}</span>
        <PillSwitch
          id="strategy-test-period"
          label={t("strategies.detail.testPeriod")}
          onChange={(period) => onChange({ ...value, period })}
          options={[
            ...periods.map((p) => ({ id: p.id, label: t(`strategies.detail.testPeriodUnit.${p.unit}`, { count: p.count }) })),
            { id: CUSTOM_PERIOD, label: t("strategies.detail.testPeriodCustom") },
          ]}
          size="sm"
          value={value.period}
        />
      </div>
      {value.period === CUSTOM_PERIOD && (
        <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
          <label className="space-y-1 text-xs text-muted">
            <span>{t("strategies.detail.testFrom")}</span>
            <input className={input} max={value.to || today} onChange={(e) => onChange({ ...value, from: e.target.value })} type="date" value={value.from} />
          </label>
          <label className="space-y-1 text-xs text-muted">
            <span>{t("strategies.detail.testTo")}</span>
            <input className={input} max={today} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} type="date" value={value.to} />
          </label>
        </div>
      )}
    </div>
  );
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
          <Link href={agentTestHref(x.id)} className="flex items-center gap-2 py-2.5 text-sm transition-colors hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/20">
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
