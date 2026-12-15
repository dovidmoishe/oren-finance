"use client";

import { useState } from "react";
import { useT } from "@/i18n/i18n";
import { cn } from "@/components/ui/utils";
import { stockLogos } from "./stock-logo-assets";

/** Remote logos arrive as ipfs:// or protocol-relative URLs; browsers need https. */
export function stockLogoUrl(url?: string | null) {
  if (!url) return undefined;
  if (url.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${url.slice("ipfs://".length)}`;
  if (url.startsWith("//")) return `https:${url}`;
  return url;
}

export interface StockLogoProps {
  ticker: string;
  /** Names the image for screen readers. Omit it when a visible label already names the stock. */
  name?: string;
  /** The API's logo; the bundled logo for well-known tickers is used when it is missing. */
  logoUrl?: string | null;
  /** Intrinsic image size in pixels; the box size comes from `className`. */
  size?: number;
  /** Box size, shape and surface. Defaults to a round 32px badge. */
  className?: string;
}

/**
 * The one stock logo: the API's image, else the bundled one, else the ticker's
 * first two letters. A logo that fails to load falls back the same way.
 */
export function StockLogo({ ticker, name, logoUrl, size = 32, className }: StockLogoProps) {
  const t = useT();
  const bundled = stockLogos[ticker.toUpperCase() as keyof typeof stockLogos];
  const src = stockLogoUrl(logoUrl) ?? bundled;
  const [failedSrc, setFailedSrc] = useState<string>();
  const box = cn("grid shrink-0 place-items-center overflow-hidden", className ?? "size-8 rounded-full");

  if (src && src !== failedSrc) {
    return (
      <span aria-hidden={name ? undefined : true} className={box}>
        {/* eslint-disable-next-line @next/next/no-img-element -- remote issuer logos come from many hosts */}
        <img
          alt={name ? t("markets.logoAlt", { name }) : ""}
          className="size-full rounded-[inherit] object-contain"
          height={size}
          loading="lazy"
          onError={() => setFailedSrc(src)}
          src={src}
          width={size}
        />
      </span>
    );
  }

  return (
    <span aria-hidden="true" className={cn(box, "bg-panel-subtle text-[10px] font-semibold text-foreground")}>
      {ticker.slice(0, 2)}
    </span>
  );
}
