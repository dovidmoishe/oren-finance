"use client";

import { usePortfolioActivityQuery } from "@/hooks/queries/portfolio";
import { useWalletStore } from "@/store/wallet-store";
import type { ExecutionStatus, PortfolioActivityItem } from "@/types";
import { ReviewOrenLink } from "@/components/review-oren-link";

function isFirstTrade(activity: PortfolioActivityItem[], receipt: ExecutionStatus) {
  // The activity endpoint returns at most 50 Oren executions. A full page
  // cannot rule out earlier trades. Wallet transfers are a separate feed.
  const executions = activity.filter((item) => item.type !== "transfer");
  if (executions.length >= 50) return false;
  const trades = executions.filter((item) =>
    (item.type === "trade" || item.type === "basket") && item.status === "confirmed"
  );
  return trades.length === 1 && trades[0].id === receipt.executionId &&
    trades[0].signature === receipt.signature && trades[0].type === "trade";
}

export function FirstTradeReview({ receipt }: { receipt: ExecutionStatus }) {
  const wallet = useWalletStore((state) => state.address);
  const active = Boolean(wallet && wallet === receipt.wallet);
  const activity = usePortfolioActivityQuery(active ? wallet : undefined);
  if (!active || !activity.isSuccess || activity.isFetching || !isFirstTrade(activity.data, receipt)) return null;
  return <div className="mt-3"><ReviewOrenLink /></div>;
}
