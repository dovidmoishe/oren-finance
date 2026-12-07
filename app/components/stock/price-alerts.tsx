"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { queryKeys } from "@/lib/query/keys";
import { createPriceAlert, deletePriceAlert, listPriceAlerts, type NewPriceAlert, type PriceAlert } from "@/services/price-alert-service";
import type { StockDetail } from "@/types";
const inputClass = "mt-1 block w-full rounded-xl border border-border bg-background px-3 py-2 text-sm";

export function StockPriceAlerts({ stock }: { stock: StockDetail }) {
  const auth = useOrenAuth();
  if (!auth.ready || !auth.authenticated || !auth.userId || stock.category !== "equity") return null;
  return <AlertPanel key={`${auth.userId}-${auth.email ?? ''}-${stock.assetId}`} stock={stock} getAccessToken={auth.getAccessToken} userId={auth.userId} />;
}

type AlertChange = { create: NewPriceAlert } | { remove: string };

function AlertPanel({ stock, getAccessToken, userId }: {
  stock: StockDetail;
  getAccessToken: () => Promise<string | null>;
  userId: string;
}) {
  const t = useT();
  const client = useQueryClient();
  const [opened, setOpened] = useState(false);
  const [mint, setMint] = useState("");
  const [direction, setDirection] = useState<PriceAlert["direction"]>("above");
  const [target, setTarget] = useState("");
  const queryKey = queryKeys.account.priceAlerts(userId, stock.assetId);
  // A failed load leaves the panel out, as alerts are optional.
  const { data: result } = useQuery({
    queryKey,
    queryFn: ({ signal }) => listPriceAlerts(getAccessToken, stock.assetId, signal),
  });
  const change = useMutation({
    mutationFn: (request: AlertChange) =>
      "remove" in request ? deletePriceAlert(getAccessToken, request.remove) : createPriceAlert(getAccessToken, request.create),
    // The list is reloaded before the form closes, so the new alert is already shown.
    onSuccess: async (_, request) => {
      await client.invalidateQueries({ queryKey });
      if ("create" in request) { setTarget(""); setOpened(false); }
    },
  });
  const busy = change.isPending;
  const error = change.isError;
  const mutate = (request: AlertChange) => {
    if (!busy) change.mutate(request);
  };

  if (!result || (!result.enabled && !result.alerts.length)) return null;
  const eligible = stock.variants.filter((variant) => result.variants.includes(variant.mint));
  const selectedMint = eligible.some((variant) => variant.mint === mint) ? mint : eligible[0]?.mint ?? "";
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!selectedMint) return;
    mutate({ create: { assetId: stock.assetId, mint: selectedMint, direction, target: target.trim().replace(",", ".") } });
  }

  return (
    <section aria-labelledby="stock-alert-heading" className="space-y-3 rounded-3xl border border-border bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="stock-alert-heading" className="font-display text-lg font-semibold">{t("priceAlerts.title")}</h2>
        {result.enabled && eligible.length > 0 && (
          <Button type="button" variant="secondary" size="sm" aria-expanded={opened} onClick={() => setOpened(!opened)}>
            {t("priceAlerts.open")}
          </Button>
        )}
      </div>
      {opened && result.enabled && eligible.length > 0 && (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-sm text-muted">{t("priceAlerts.detail")}</p>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium">{t("priceAlerts.variant")}
              <select className={inputClass} value={selectedMint} onChange={(event) => setMint(event.target.value)}>
                {eligible.map((variant) => (
                  <option key={variant.mint} value={variant.mint}>
                    {variant.name} ({variant.mint.slice(0, 5)}…{variant.mint.slice(-4)})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">{t("priceAlerts.direction")}
              <select className={inputClass} value={direction} onChange={(event) => setDirection(event.target.value === "above" ? "above" : "below")}>
                <option value="above">{t("priceAlerts.above")}</option>
                <option value="below">{t("priceAlerts.below")}</option>
              </select>
            </label>
            <label className="text-sm font-medium">{t("priceAlerts.target")}
              <input className={inputClass} inputMode="decimal" maxLength={21} required value={target} onChange={(event) => setTarget(event.target.value)} />
            </label>
          </fieldset>
          <Button type="submit" variant="primary" size="sm" disabled={busy}>{t("priceAlerts.create")}</Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-negative">{t("priceAlerts.error")}</p>}
      {result.alerts.length > 0 && (
        <ul className="divide-y divide-border">
          {result.alerts.map((alert) => (
            <li key={alert.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{alert.variant} · {t(`priceAlerts.${alert.direction}`)} {t("priceAlerts.targetUsd", { target: alert.target })} · {t(`priceAlerts.${alert.state}`)}</span>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => mutate({ remove: alert.id })}>
                {t("priceAlerts.cancel")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
