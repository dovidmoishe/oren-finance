/**
 * Shared types for strategy templates: the gate report every version carries,
 * run holds, and the rules card a user approves. The strategy contract itself
 * (params, context, decisions) is enforced in `src/strategies/contract.ts`.
 */

export type ParamSpec =
  | {
      type: 'integer' | 'number';
      label: string;
      min: number;
      max: number;
      default: number;
      step?: number;
    }
  | {
      type: 'enum';
      label: string;
      options: string[];
      default: string;
    }
  | {
      type: 'asset';
      label: string;
      default: string;
    };

export type ParamSchema = Record<string, ParamSpec>;
export type ParamValue = number | string;
export type Params = Record<string, ParamValue>;

/** Everything a strategy may read. Nothing else reaches the sandbox. */
export interface StrategyContext {
  /** Research only. Same sessions as closes, null where no observation was known. */
  holders?: Record<
    string,
    {
      count: (number | null)[];
      growth30dPct: (number | null)[];
      whaleNetFlowPct: (number | null)[];
      investorTop10Pct: (number | null)[];
    }
  >;
  /** Decision time, ms since epoch (a regular-session hour). */
  at: number;
  /** Completed daily closes per asset in the run's universe, oldest first, up to 300 sessions. */
  closes: Record<string, number[]>;
  /** Completed daily closes of the market index (QQQ), oldest first. */
  indexCloses: number[];
  /** Share of the universe whose latest close is at or above its prior 20-day mean. */
  breadthPct: number | null;
}

/** One condition behind a decision, recorded so every action can be explained. */
export interface Check {
  /** Stable id, such as `index_above_average`. */
  id: string;
  /** Plain-language condition, such as "QQQ above its 200-day average". */
  label: string;
  value: number | null;
  threshold: number | null;
  pass: boolean;
}

export type StrategyState = Record<string, unknown> | null;

export interface Decision {
  /** Target weight per asset, each 0 to 1, summing to at most 1. Missing assets are sold. */
  targets: Record<string, number>;
  checks: Check[];
  /** Carried to the next decision; recorded with it so a run can be replayed. */
  state: StrategyState;
}

export type GateId = 'loads' | 'replay' | 'sweep' | 'backtest';

export interface GateResult {
  id: GateId;
  pass: boolean;
  /** One plain sentence: what was checked and what happened. */
  summary: string;
}

/** Behaviour of one equity curve over one window. Null when the window has no data. */
export interface WindowStats {
  returnPct: number;
  cagrPct: number;
  maxDrawdownPct: number;
  /** Share of hours with any position held. */
  investedPct: number;
  /** Times the targets moved, per year (strategies only). */
  changesPerYear?: number;
}

export interface SweepRow {
  params: Record<string, number | string>;
  /** Why this setting was tried, such as "average_days at its minimum". */
  label: string;
  error: string | null;
  fills: number;
  fillsPerYear: number;
  /** Trading costs (spread, slippage, fees) as a share of average equity, per year. */
  costPctPerYear: number;
  /** Value traded per year as a multiple of average equity: 12 is the whole portfolio twelve times. */
  turnoverPerYear: number;
  stats: WindowStats | null;
}

export interface PeriodRow {
  label: string;
  from: string;
  to: string;
  strategy: WindowStats | null;
  buyAndHold: WindowStats | null;
}

export interface GateReport {
  /** Gate runner version, bumped when the rules of the gates change. */
  runner: string;
  /** sha256 of the strategy source. */
  hash: string;
  assets: string[];
  index: string;
  /** Reporting window; history before it is warm-up only. */
  window: { from: string; to: string };
  /** Drafts tried before this one, counting it. 50 tries are 50 chances to overfit. */
  variantsTried: number;
  /** Trading-cost budget: no allowed setting may spend more than this share of equity a year. */
  maxCostPctPerYear: number;
  /** Round-trip cost assumed per asset, in basis points. */
  roundTripBps: Record<string, number>;
  /** Trading costs of the default backtest, as a share of average equity per year. */
  costPctPerYear: number | null;
  turnoverPerYear: number | null;
  /** Gate reports before gates-v2 capped fills instead of cost. */
  maxFillsPerYear?: number;
  passed: boolean;
  gates: GateResult[];
  /** Plain-language cautions that do not fail a gate, such as a deeper worst drop than buy-and-hold. */
  warnings: string[];
  defaults: Record<string, number | string> | null;
  replay: { decisions: number; mismatches: number } | null;
  sweep: SweepRow[];
  periods: PeriodRow[];
  /** Calendar years that test a strategy: 2008, 2020 and 2022. */
  stressYears: PeriodRow[];
  fills: number | null;
  /** The last decision of the default backtest, so a card can quote real checks. */
  latest: {
    at: string;
    targets: Record<string, number>;
    checks: Check[];
  } | null;
}

/** A run's limits document as stored; parsed and enforced by `src/strategies/limits.ts`. */
export interface RunLimitsDoc {
  version: 1;
  allowedAssets: string[];
  maxPositionPct: number;
  maxOrderUsd: number;
  maxDrawdownPct: number;
  maxDailyLossPct: number | null;
  maxCostPctPerYear: number;
  maxRoundTripBps: number;
}

/**
 * How an agent's daily closes are priced, chosen when it starts and fixed
 * for its life. `stock`: the Tokens stock-market feed, or CoinGecko for a
 * listed ETF; every agent started before price modes reads this way.
 * `coingecko_token`: CoinGecko's daily price of the tokenized stock itself,
 * pinned to one CoinGecko coin when the agent starts.
 */
export type PriceMode = 'stock' | 'coingecko_token';

export const PRICE_MODES: readonly PriceMode[] = ['stock', 'coingecko_token'];

/** The CoinGecko coin a `coingecko_token` agent's asset is pinned to. */
export interface PinnedPriceSource {
  mode: 'coingecko_token';
  coingeckoId: string;
  /** The Solana mint CoinGecko resolved the coin from; null for a reviewed ETF coin. */
  mint: string | null;
  /** When the coin was pinned (ISO). */
  pinnedAt: string;
}

/** Where one series a decision read came from. */
export type PriceSourceKind =
  'coingecko_token' | 'coingecko_etf' | 'stock_feed';

/** One series behind a decision, so the decision can be traced to its data. */
export interface DecisionPriceInput {
  /** The ticker, or QQQ for the market index. */
  asset: string;
  role: 'asset' | 'index';
  source: PriceSourceKind;
  coingeckoId: string | null;
  mint: string | null;
  /** Completed sessions read. */
  sessions: number;
  /** NYSE date (YYYY-MM-DD) of the latest close read; null when the market gave no sessions. */
  lastSession: string | null;
  lastClose: number | null;
}

/** What a decision was made from: its price mode and every series it read. */
export interface DecisionInputs {
  /** The decision's time (ISO), as recorded in strategy_decisions. */
  at: string;
  priceMode: PriceMode;
  prices: DecisionPriceInput[];
}

/** Where a run's ticker trades: the Tokens asset and the token Oren fills. */
export interface AssetRef {
  assetId: string;
  mint: string;
  /** Set when daily closes come from CoinGecko (an ETF with no Tokens stock feed, or a pinned token coin). */
  coingeckoId?: string;
  /** Set on `coingecko_token` agents: the coin its closes must come from. Absent means `stock`. */
  price?: PinnedPriceSource;
  /** Token decimals and the scaled-UI multiplier, to show shares; 8 and 1 when unknown. */
  decimals?: number;
  uiMultiplier?: number;
}

/** A paper run's book. Raw amounts are integers as strings: micro-USDC and token base units. */
export interface PaperRunBook {
  cashUsdcRaw: string;
  positions: Record<string, { mint: string; quantityRaw: string }>;
  peakUsd: number;
  /** Value at the last trading day's close, for the one-day limit. */
  previousCloseUsd: number | null;
  /** NYSE date (YYYY-MM-DD) the run was last marked on. */
  markDay: string | null;
  lastMarkUsd: number | null;
  lastMarkAt: string | null;
  /** Trading costs paid, kept for the last 12 months. */
  costs: { at: string; usd: number }[];
  /** Paper money the run started with, in USD. */
  startingUsd?: number;
  /** Fills and skipped orders on `markDay`, for the daily summary. */
  dayFills?: number;
  daySkips?: number;
  /** When the decision the book was last rebalanced to was recorded (ISO), so a step that failed after deciding still trades on retry. */
  appliedDecisionAt?: string | null;
  /** The data the latest decision read; absent before an agent's first decision with recorded inputs. */
  lastDecisionInputs?: DecisionInputs | null;
}

export type HoldKind = 'user' | 'kill' | 'feed' | 'limit' | 'market';

export interface RunHold {
  kind: HoldKind;
  /** Typed cause, read back as the explanation, such as "price feed stale since 14:02". */
  cause: string;
  since: string;
}

export type StrategyAuthorKind = 'oren' | 'user' | 'agent';

export type VersionStatus =
  'draft' | 'gated' | 'paper' | 'approved' | 'live' | 'retired';

/** How a version was written, for the model-creation benchmark. */
export interface VersionAuthoring {
  model: string | null;
  attempts: number;
  thesis: string | null;
  /** How the code departs from the thesis, as the author declared it. */
  changes?: string[];
  /** The `agent_runs` row with the full conversation that wrote it. */
  agentRunId?: string;
  promptVersion?: string;
}

/** What a user reads and approves: generated from the schema, checks and gate report. */
export interface RulesCard {
  name: string;
  summary: string;
  /**
   * Every way the strategy departs from what the user asked for, as the
   * author declared it, such as "Checks weekly instead of daily to stay under
   * the trading cap". Empty when it does exactly what was asked. The user sees
   * and approves these with the card.
   */
  changesFromThesis: string[];
  assets: string[];
  params: {
    name: string;
    label: string;
    value: number | string;
    allowed: string;
  }[];
  /** The conditions every decision reports, by label. */
  checks: string[];
  behaviour: {
    worstDropPct: number | null;
    buyAndHoldWorstDropPct: number | null;
    investedPct: number | null;
    changesPerYear: number | null;
    /** Expected trading costs per year, as a share of the money. */
    costPctPerYear: number | null;
  };
  warnings: string[];
  gatesPassed: boolean;
}

/** Strategy tests on paper money (`src/strategies/strategy-tests.*`). */
export type StrategyTestStatus = 'running' | 'done' | 'failed';

/** Where a test's daily closes for one asset came from. */
export interface TestAssetSource {
  /** Explicit feed selection, including ETF-only tests where both modes can use the same coin. */
  priceMode?: PriceMode;
  asset: string;
  /** CoinGecko daily closes, or the Tokens stock feed when CoinGecko has no coin for the stock (labelled in the result and UI). */
  source: 'coingecko' | 'tokens';
  coingeckoId: string | null;
  /** The Solana mint CoinGecko resolved the coin from, when looked up by contract. */
  mint: string | null;
  /** Completed sessions available before the test window, for the strategy's warm-up; 0 until the test has read its prices. */
  sessionsBefore: number;
  /** The Tokens asset the closes are read for; absent on tests saved before sources were pinned. */
  assetId?: string;
  /** When the source was pinned (ISO), at the test's start; a recovered test reads the same one. */
  pinnedAt?: string;
  /** Set when CoinGecko listed no coin and the Tokens stock feed stands in. */
  fallback?: boolean;
}

export type TestPlayKind = 'buy' | 'sell' | 'skip' | 'hold' | 'error';

/** One thing the strategy did, or chose not to do, at a session's close. */
export interface TestPlay {
  kind: TestPlayKind;
  asset: string | null;
  /** Money moved, in USD: spent on a buy, received on a sell, asked for on a skip. */
  usd: number | null;
  shares: number | null;
  /** The session close the play was filled at. */
  price: number | null;
  /** Trading costs of this fill against a frictionless one, in USD. */
  costUsd: number | null;
  /** Why a buy was skipped, as the limit or rule put it. */
  reason: string | null;
  /** Built from the recorded checks, never from a model. */
  explanation: string;
}

/** One NYSE session of a test: the decision at its close, the plays and the marks after them. */
export interface TestDay {
  /** NYSE date, YYYY-MM-DD. */
  session: string;
  /** Decision time: the session's close. */
  at: string;
  closes: Record<string, number>;
  targets: Record<string, number>;
  checks: Check[];
  plays: TestPlay[];
  /** Worth after the plays, marked at what the holdings would fetch if sold at the close. */
  equityUsd: number;
  cashUsd: number;
  /** Buying the same assets in equal parts at the first close and holding, marked the same way. */
  buyAndHoldUsd: number;
}

export interface StrategyTestResult {
  window: { from: string; to: string; sessions: number };
  startingUsd: number;
  assets: string[];
  params: Params;
  limits: RunLimitsDoc;
  /** Round trip charged per asset, in basis points, half on each side, plus the fixed fee per fill. */
  roundTripBps: Record<string, number>;
  feeUsd: number;
  sources: TestAssetSource[];
  /** Where the market index (QQQ) closes came from. */
  indexSource: TestAssetSource;
  days: TestDay[];
  endUsd: number;
  buyAndHoldEndUsd: number;
  costUsd: number;
  fills: number;
  skips: number;
  /** Set when a run-level limit stopped the test: it sold to cash and held cash after. */
  stop: { session: string; cause: string } | null;
  /** Share of the money in each asset at the last close, from the simulated positions. */
  endWeights: Record<string, number>;
  warnings: string[];
}

/** A test as the API returns it. */
export interface StrategyTestView {
  id: string;
  versionId: string;
  status: StrategyTestStatus;
  assets: string[];
  params: Params;
  startingUsd: number;
  windowStart: string | null;
  windowEnd: string | null;
  sources: TestAssetSource[];
  /** Full result; null in lists and while running. */
  result: StrategyTestResult | null;
  /** Worth at the end, and buy-and-hold's, also in lists. */
  endUsd: number | null;
  buyAndHoldEndUsd: number | null;
  summary: string | null;
  /** The model that wrote the summary, or `template` when it was built without one. */
  summaryModel: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

/*
 * Response shapes of `src/strategies/strategies.controller.ts`, for clients.
 * The controller builds them in `strategy-versions.store.ts` and
 * `strategy-runs.store.ts`; keep these in step with those builders.
 */

export type RunStatus = 'running' | 'held' | 'ended';

export type RunEventType =
  | 'created'
  | 'params'
  | 'limits'
  | 'hold'
  | 'release'
  | 'decision'
  | 'order'
  | 'fill'
  | 'skip'
  | 'summary'
  | 'watch'
  | 'ended';

/** One strategy in `GET /me/strategies`: its latest version, built-in or the user's. */
export interface StrategySummary {
  id: string;
  slug: string | null;
  name: string;
  summary: string;
  authorKind: StrategyAuthorKind;
  thesis: string | null;
  versionId: string;
  version: number;
  status: VersionStatus;
  model: string | null;
  changes: string[];
  costPctPerYear: number | null;
  defaultAssets: string[];
  createdAt: string;
}

/** A preset test window, counted back from the last completed close. */
export interface TestPeriodOption {
  id: string;
  unit: 'week' | 'month' | 'year';
  count: number;
  sessions: number;
}

/** The windows a test can replay: presets, or custom dates within these session bounds. */
export interface TestPeriods {
  periods: TestPeriodOption[];
  defaultPeriod: string;
  customSessions: { min: number; max: number };
}

export interface StrategiesResponse {
  strategies: StrategySummary[];
  limitLabels: Record<Exclude<keyof RunLimitsDoc, 'version'>, string>;
  maxCostBudgetPct: number;
  /** Absent from an older API; clients then test the server's default window. */
  testPeriods?: TestPeriods;
}

/** `GET /me/strategies/versions/:id`: the card a user approves, with default limits. */
export interface StrategyVersionView {
  id: string;
  version: number;
  status: VersionStatus;
  source: string;
  paramsSchema: ParamSchema;
  card: RulesCard;
  defaultAssets: string[];
  defaultLimits: RunLimitsDoc;
}

/** One run in `GET /me/strategy-runs`: an agent in the app. */
export interface StrategyRunSummary {
  id: string;
  versionId: string;
  /** The agent's own name, or its strategy's when it has none. */
  name: string;
  strategyName: string;
  /** Watcher and Re-tester findings waiting on the user. */
  openFindings: number;
  /** The latest recorded event, explained; null before the first. */
  latest: { type: RunEventType; explanation: string; at: string } | null;
  version: number;
  mode: 'paper' | 'live';
  priceMode: PriceMode;
  assets: string[];
  status: RunStatus;
  holdReasons: string[];
  valueUsd: number | null;
  startingUsd: number | null;
  lastDecisionAt: string | null;
  createdAt: string;
}

/** `GET /me/strategy-runs/:id`: a run with its last decision and recent events. */
export interface StrategyRunView {
  id: string;
  /** The agent's own name, or its strategy's when it has none. */
  name: string;
  strategyName: string;
  /** The playbook version the agent follows. */
  versionId: string;
  status: RunStatus;
  holdReasons: string[];
  assets: string[];
  priceMode: PriceMode;
  /** Where each asset's closes, and the index's, come from. */
  priceSources: RunPriceSource[];
  params: Params;
  paramsSchema: ParamSchema;
  limits: RunLimitsDoc;
  limitLines: string[];
  book: PaperRunBook | null;
  nextAt: string | null;
  lastDecisionAt: string | null;
  endedAt: string | null;
  createdAt: string;
  card: RulesCard;
  decision: {
    at: string;
    targets: Record<string, number>;
    checks: Check[];
    /** The series it read; null for decisions recorded before inputs were kept. */
    inputs: DecisionInputs | null;
  } | null;
  events: {
    id: number;
    at: string;
    type: RunEventType;
    explanation: string;
    inputs?: DecisionInputs;
  }[];
}

/** One series an agent reads, as pinned when it started. */
export interface RunPriceSource {
  asset: string;
  role: 'asset' | 'index';
  source: PriceSourceKind;
  coingeckoId: string | null;
  mint: string | null;
  pinnedAt: string | null;
}
