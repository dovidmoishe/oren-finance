"use client";

import Link from "next/link";
import { useOrenAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui";
import { useT } from "@/i18n/i18n";
import { useMarketForYou } from "@/hooks/queries/market";
import { StockLogo } from "@/components/stock/stock-logo";
import { interestLabelKey } from "@/services/preferences-service";

export function MarketForYou() {
  const auth = useOrenAuth();
  if (!auth.ready || !auth.authenticated || !auth.userId) return null;
  return <ForYouSection getAccessToken={auth.getAccessToken} userId={auth.userId} />;
}

function ForYouSection({ getAccessToken, userId }: { getAccessToken: () => Promise<string | null>; userId: string }) {
  const t = useT();
  const forYou = useMarketForYou(userId, getAccessToken);
  const result = forYou.isPending || (forYou.isError && forYou.isFetching) ? "loading" : forYou.isError ? "error" : forYou.data;

  return (
    <section aria-labelledby="market-for-you-heading" className="rounded-3xl border border-border bg-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="market-for-you-heading" className="font-display text-lg font-semibold">{t("marketForYou.title")}</h2>
        {typeof result === "object" && result.state !== "no_preferences" && (
          <Button href="/app/settings/preferences" size="sm" variant="ghost">{t("marketForYou.edit")}</Button>
        )}
      </div>
      {result === "loading" && <p className="mt-2 text-sm text-muted" role="status">{t("markets.loadingData")}</p>}
      {result === "error" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted" role="status">{t("marketForYou.error")}</p>
          <Button type="button" size="sm" variant="secondary" onClick={() => void forYou.refetch()}>{t("preferences.retry")}</Button>
        </div>
      )}
      {typeof result === "object" && result.state === "no_preferences" && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted">{t("marketForYou.chooseDetail")}</p>
          <Button href="/app/settings/preferences" size="sm" variant="secondary">{t("marketForYou.choose")}</Button>
        </div>
      )}
      {typeof result === "object" && result.state === "no_matches" && (
        <p className="mt-2 text-sm text-muted">{t("marketForYou.empty")}</p>
      )}
      {typeof result === "object" && result.state === "ready" && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {result.items.map((stock) => (
            <li key={stock.assetId} className="min-w-0">
              <Link
                className="flex items-center gap-3 rounded-xl border border-border px-3 py-3 hover:bg-panel-subtle focus-visible:outline-2 focus-visible:outline-offset-2"
                href={`/app/stocks/${encodeURIComponent(stock.assetId)}`}
                prefetch={false}
              >
                <StockLogo logoUrl={stock.logoUrl} name={stock.name} ticker={stock.ticker} />
                <span className="min-w-0">
                  <span className="block truncate text-sm"><strong>{stock.ticker}</strong> <span className="text-muted">{stock.name}</span></span>
                  <span className="block truncate text-xs text-muted">{t(interestLabelKey(stock.interestId ?? stock.sectorId))}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
