// Generated from apps/web/lib/strategy-prices.ts by pnpm generate:prices in apps/web/.
export const PRICE_MODES = ["stock", "coingecko_token"] as const;
export type PriceMode = "stock" | "coingecko_token";
export type PriceSourceKind = "coingecko_token" | "coingecko_etf" | "stock_feed";
export type RunPriceSource = {
    asset: string;
    role: "asset" | "index";
    source: "coingecko_token" | "coingecko_etf" | "stock_feed";
    coingeckoId: string | null;
    mint: string | null;
    pinnedAt: string | null;
};
export type DecisionPriceInput = {
    asset: string;
    role: "asset" | "index";
    source: "coingecko_token" | "coingecko_etf" | "stock_feed";
    coingeckoId: string | null;
    mint: string | null;
    sessions: number;
    lastSession: string | null;
    lastClose: number | null;
};
export type DecisionInputs = {
    at: string;
    priceMode: "stock" | "coingecko_token";
    prices: {
        asset: string;
        role: "asset" | "index";
        source: "coingecko_token" | "coingecko_etf" | "stock_feed";
        coingeckoId: string | null;
        mint: string | null;
        sessions: number;
        lastSession: string | null;
        lastClose: number | null;
    }[];
};
export type TestAssetSource = {
    asset: string;
    source: "coingecko" | "tokens";
    coingeckoId: string | null;
    mint: string | null;
    sessionsBefore: number;
    assetId?: string | undefined;
    pinnedAt?: string | undefined;
    fallback?: boolean | undefined;
    priceMode?: "stock" | "coingecko_token" | undefined;
};
