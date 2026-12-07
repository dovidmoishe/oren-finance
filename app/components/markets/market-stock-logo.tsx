"use client";

import { useState } from "react";
import { useT } from "@/i18n/i18n";
import type { StockSummary } from "@/types";

export function MarketStockLogo({ stock, size = "md" }: { stock: StockSummary; size?: "md" | "lg" }) {
  const box = size === "lg" ? "size-14" : "size-8";
  const t = useT();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const logoUrl = stock.logoUrl;

  if (logoUrl && logoUrl !== failedUrl) {
    const src = logoUrl.startsWith("ipfs://")
      ? `https://ipfs.io/ipfs/${logoUrl.slice("ipfs://".length)}`
      : logoUrl.startsWith("//") ? `https:${logoUrl}` : logoUrl;

    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        alt={t("markets.logoAlt", { name: stock.name })}
        className={`${box} shrink-0 rounded-full object-contain`}
        width={size === "lg" ? 56 : 32}
        height={size === "lg" ? 56 : 32}
        loading="lazy"
        onError={() => setFailedUrl(logoUrl)}
        src={src}
      />
    );
  }

  return (
    <span className={`flex ${box} shrink-0 items-center justify-center rounded-full bg-panel-subtle font-semibold ${size === "lg" ? "text-base" : "text-[10px]"}`}>
      {stock.ticker.slice(0, 2)}
    </span>
  );
}
