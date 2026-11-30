"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useLocale } from "next-intl";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { apiRequest } from "@/services/api-client";

type Award = {
  id: string;
  ticker: string;
  deadline: string;
  status: "available" | "pending" | "paused" | "paid" | "expired";
  signature: string | null;
  amount: string | null;
};
type Summary = {
  enabled: boolean;
  current?: { volume: string; trades: number; endsAt: string } | null;
  awards?: Award[];
};

export function WeeklyRewards() {
  const { getAccessToken } = useOrenAuth();
  const t = useT();
  const locale = useLocale();
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState("");
  const [refresh, setRefresh] = useState(0);
  const tokenHeaders = useCallback(async () => {
    const token = await getAccessToken();
    if (!token) throw new Error("Session unavailable");
    return { Authorization: "Bearer " + token };
  }, [getAccessToken]);
  const pending =
    data?.awards?.some(
      (a) => a.status === "pending" || a.status === "paused",
    ) ?? false;
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const result = await apiRequest<Summary>("rewards/weekly/me", {
          headers: await tokenHeaders(),
          cache: "no-store",
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setData(result);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    };
    void load();
    const timer = setInterval(
      () => {
        if (!document.hidden) void load();
      },
      pending ? 10000 : 60000,
    );
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [refresh, pending, tokenHeaders]);
  async function claim(id: string) {
    setBusy(id);
    setError(false);
    try {
      const result = await apiRequest<{ status: "pending" | "paid" }>(
        "rewards/weekly/" + id + "/claim",
        { method: "POST", headers: await tokenHeaders() },
      );
      setData(
        (d) =>
          d && {
            ...d,
            awards: d.awards?.map((a) =>
              a.id === id ? { ...a, status: result.status } : a,
            ),
          },
      );
      setRefresh((v) => v + 1);
    } catch {
      setError(true);
    } finally {
      setBusy("");
    }
  }
  if (data?.enabled === false || (!data && !error)) return null;
  const date = (d: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(d));
  return (
    <section
      className="rounded-2xl border border-border bg-panel p-5"
      aria-labelledby="weekly-title"
    >
      <h2 id="weekly-title" className="text-lg font-semibold">
        {t("weekly.title")}
      </h2>
      {data?.current && (
        <>
          <p className="mt-2 text-sm font-medium tabular-nums">
            {t("weekly.progress", {
              volume: new Intl.NumberFormat(locale, {
                style: "currency",
                currency: "USD",
              }).format(Number(data.current.volume)),
              trades: data.current.trades,
            })}
          </p>
          <p className="mt-1 text-sm text-muted">
            {t("weekly.rules", { date: date(data.current.endsAt) })}
          </p>
        </>
      )}
      <ul aria-live="polite">
        {data?.awards?.map((a) => (
          <li
            key={a.id}
            className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm"
          >
            <div>
              <p className="font-medium">
                {t("weekly.award", { stock: a.ticker })}
              </p>
              <p className="text-muted">
                {a.status === "available"
                  ? t("weekly.deadline", { date: date(a.deadline) })
                  : a.status === "paid"
                    ? t("weekly.paid", {
                        amount: a.amount ?? "",
                        stock: a.ticker,
                      })
                    : a.status === "expired"
                      ? t("weekly.expired")
                      : a.status === "paused"
                        ? t("weekly.paused")
                        : t("weekly.pending")}
              </p>
            </div>
            {a.status === "available" && (
              <Button
                variant="primary"
                className="min-h-11"
                disabled={!!busy}
                onClick={() => void claim(a.id)}
              >
                {busy === a.id ? t("weekly.claiming") : t("weekly.claim")}
              </Button>
            )}
            {a.status === "paid" && a.signature && (
              <a
                className="inline-flex min-h-11 items-center gap-1 underline"
                href={
                  "https://explorer.solana.com/tx/" +
                  encodeURIComponent(a.signature)
                }
                target="_blank"
                rel="noreferrer"
              >
                {t("weekly.receipt")}
                <ExternalLink size={14} aria-hidden />
              </a>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-3 text-sm">
          {t("weekly.error")}{" "}
          <button
            className="underline"
            onClick={() => setRefresh((v) => v + 1)}
          >
            {t("common.retry")}
          </button>
        </p>
      )}
    </section>
  );
}
