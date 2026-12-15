"use client";

import { useCallback } from "react";
import { useOrenAuth } from "@/components/auth/auth-context";
import { useStockResearch } from "@/hooks/queries/stock";
import { shownFromUnknown, useShownMessage } from "@/i18n/i18n";
import { opposingViews } from "@/lib/company-research";
import { recordResearchSourceOpen } from "@/services/research-service";
import type { StockResearch } from "@/types";

/** The research panel's state: the signed-in report, its load and error states, and source tracking. */
export function useStockResearchPanel(assetId: string) {
  const auth = useOrenAuth();
  const wallet = auth.address;
  const getAccessToken = auth.getAccessToken;
  const research = useStockResearch(assetId, wallet, getAccessToken);
  const report: StockResearch | undefined = wallet ? research.data : undefined;
  const loading = research.isFetching;
  // A refetch in flight hides the last error, as a manual retry did before.
  const errorText = useShownMessage(research.isError && !research.isFetching ? shownFromUnknown(research.error, "research.unavailable") : undefined);
  const views = opposingViews(report?.opinions.data?.items);

  /** Counts a source opened from the panel; a failed count never blocks the link. */
  const recordSource = useCallback(() => {
    if (!wallet) return;
    void getAccessToken()
      .then((token) =>
        token ? recordResearchSourceOpen(assetId, wallet, token) : undefined,
      )
      .catch(() => undefined);
  }, [assetId, getAccessToken, wallet]);

  return {
    auth,
    wallet,
    report,
    loading,
    errorText,
    bullishView: views.bullish,
    bearishView: views.bearish,
    refresh: () => void research.refetch(),
    recordSource,
  };
}
