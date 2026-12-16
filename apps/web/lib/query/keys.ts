import type { ChartInterval, ChartRange, PortfolioRange, SocialTimeframe } from "@/types";

/**
 * Query keys for server state. Everything owned by a signed-in wallet sits
 * under `["wallet", address]`, so signing out or switching wallets clears it
 * with one `removeQueries({ queryKey: queryKeys.wallet.all })`.
 */
export const queryKeys = {
  wallet: {
    all: ["wallet"] as const,
    scope: (wallet: string) => ["wallet", wallet] as const,
    portfolio: (wallet: string) => ["wallet", wallet, "portfolio"] as const,
    history: (wallet: string, range: PortfolioRange) => ["wallet", wallet, "portfolio-history", range] as const,
    activity: (wallet: string) => ["wallet", wallet, "activity"] as const,
    calendar: (wallet: string, input: object) => ["wallet", wallet, "calendar", input] as const,
    calendarDay: (wallet: string, date: string, input: object) => ["wallet", wallet, "calendar-day", date, input] as const,
    limitOrders: (wallet: string) => ["wallet", wallet, "limit-orders"] as const,
    pendingApprovals: (wallet: string) => ["wallet", wallet, "pending-approvals"] as const,
    vaults: (wallet: string) => ["wallet", wallet, "vaults"] as const,
    research: (wallet: string, assetId: string) => ["wallet", wallet, "research", assetId] as const,
    newsForYou: (wallet: string, userId: string) => ["wallet", wallet, "news-for-you", userId] as const,
    feedback: (wallet: string) => ["wallet", wallet, "feedback"] as const,
    /** Chat models and this wallet's daily allowance left. */
    agentModels: (wallet: string) => ["wallet", wallet, "agent-models"] as const,
  },
  market: {
    all: ["market"] as const,
    stocks: () => ["market", "stocks"] as const,
    trending: () => ["market", "trending"] as const,
    opportunities: () => ["market", "opportunities"] as const,
    search: (query: string) => ["market", "search", query] as const,
    sparkline: (assetId: string) => ["market", "sparkline", assetId] as const,
    /** Personalized picks belong to the signed-in account, not a wallet. */
    forYouAll: ["market", "for-you"] as const,
    forYou: (userId: string) => ["market", "for-you", userId] as const,
  },
  stock: {
    all: ["stock"] as const,
    detail: (assetId: string) => ["stock", assetId, "detail"] as const,
    chart: (assetId: string, range: ChartRange, interval?: ChartInterval) => ["stock", assetId, "chart", range, interval ?? null] as const,
    analysis: (assetId: string) => ["stock", assetId, "analysis"] as const,
    news: (assetId: string) => ["stock", assetId, "news"] as const,
  },
  news: {
    trending: () => ["news", "trending"] as const,
  },
  /** Public marketing-page reads. */
  landing: {
    closes: () => ["landing", "closes"] as const,
    chatStocks: () => ["landing", "chat-stocks"] as const,
  },
  /** Reads owned by the signed-in account rather than a wallet. */
  account: {
    all: ["account"] as const,
    priceAlerts: (userId: string, assetId: string) => ["account", userId, "price-alerts", assetId] as const,
    preferences: (userId: string) => ["account", userId, "preferences"] as const,
    strategies: (userId: string) => ["account", userId, "strategies"] as const,
    strategyAccess: (userId: string) => ["account", userId, "strategy-access"] as const,
    strategyVersion: (userId: string, versionId: string) => ["account", userId, "strategy-version", versionId] as const,
    strategyRuns: (userId: string) => ["account", userId, "strategy-runs"] as const,
    strategyRun: (userId: string, runId: string) => ["account", userId, "strategy-run", runId] as const,
    strategyFindings: (userId: string, runId: string) => ["account", userId, "strategy-run", runId, "findings"] as const,
    strategyDraft: (userId: string, draftId: string) => ["account", userId, "strategy-draft", draftId] as const,
    strategyTests: (userId: string) => ["account", userId, "strategy-tests"] as const,
    strategyTest: (userId: string, testId: string) => ["account", userId, "strategy-test", testId] as const,
    weeklyRewards: (userId: string) => ["account", userId, "weekly-rewards"] as const,
  },
  /** The PR 142 preview's paper trading benchmark, the same for every viewer. */
  paperLab: {
    benchmark: () => ["paper-lab", "benchmark"] as const,
  },
  /** Public Wrapped lookup progress, keyed by the opaque token. */
  wrapped: {
    address: (token: string) => ["wrapped", "address", token] as const,
  },
  /** Files rendered by the web app's card routes, for sharing. */
  card: {
    image: (id: string) => ["card", id, "image"] as const,
    video: (id: string) => ["card", id, "video"] as const,
    /** The public wall of posts cards, newest first; the same for every viewer. */
    wall: () => ["card", "wall"] as const,
  },
  social: {
    leaderboard: (timeframe: SocialTimeframe) => ["social", "leaderboard", timeframe] as const,
    trader: (slug: string, timeframe: SocialTimeframe) => ["social", "trader", slug, timeframe] as const,
  },
  /** Agent-connection reads; the account (not a wallet) owns them. */
  mcp: {
    all: ["mcp"] as const,
    connections: () => ["mcp", "connections"] as const,
    delegation: (wallet: string) => ["mcp", "delegation", wallet] as const,
    intent: (intentId: string) => ["mcp", "intent", intentId] as const,
    interaction: (uid: string) => ["mcp", "interaction", uid] as const,
  },
};
