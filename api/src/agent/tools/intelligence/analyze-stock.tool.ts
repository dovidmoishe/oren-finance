import { Injectable, Logger } from '@nestjs/common';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
import { TokenResearchService } from '../../../market/token-research.service';
import { analysisModelOutput } from '../../agent-reply';
import {
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { AgentStockResolver } from '../stock-resolver';
import { required } from '../tool-input';
import { GetHolderActivityTool } from './get-holder-activity.tool';
import {
  tokenResearchDetails,
  tokenResearchModelOutput,
} from './token-research-output';

type Stock = { id: string; ticker: string };

@Injectable()
export class AnalyzeStockTool implements AgentTool {
  private readonly log = new Logger(AnalyzeStockTool.name);
  readonly name = 'analyzeStock';
  readonly activity = {
    running: 'Running the analysis',
    done: 'Ran the analysis',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    "Get Oren's own plain-English technical read for a stock, plus a details block of the deterministic numbers (score, RSI, MACD, levels, limit zones). Also returns the stock's Solana token as CoinGecko sees it (price, 24h volume, market cap, gap to the stock price), its DEX liquidity and recent buy and sell swaps, and, for signed-in users, holder count, growth and concentration. Each section carries its source and time and may be unavailable. This is Oren analysis, not Drip and not a writer opinion. Explain the plain read. Do not invent prices or a buy/sell call, and do not attribute this read to Drip or Drip Stack. Do not use this for a company report, fundamentals, what a company does, or sentiment.",
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly intelligence: IntelligenceService,
    private readonly holders: GetHolderActivityTool,
    private readonly research: TokenResearchService,
  ) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    const [analysis, token, holders] = await Promise.all([
      this.intelligence.getAnalysis(stock.id),
      this.tokenResearch(stock),
      this.holderActivity(stock, context),
    ]);
    const model = analysisModelOutput(analysis);
    const details = [
      model.details,
      ...(token ? tokenResearchDetails(token) : []),
      holders?.line,
    ].filter(Boolean);
    return {
      output: {
        ...analysis,
        ...(token && { tokenResearch: token }),
        ...(holders && { holders: holders.output }),
      },
      modelOutput: {
        ...model,
        ...(details.length ? { details: details.join('\n\n') } : {}),
        ...(token && { token_market: tokenResearchModelOutput(token) }),
        ...(holders && { holders: holders.modelOutput }),
      },
      artifact: { type: 'analysis', data: analysis },
    };
  }

  /** Token research never blocks the technical read; sections fail alone. */
  private async tokenResearch(stock: Stock) {
    if (!this.research.configured) return null;
    try {
      return await this.research.research(stock.id);
    } catch (error) {
      this.warn('token', stock, error);
      return null;
    }
  }

  private async holderActivity(stock: Stock, context: AgentToolContext) {
    if (!this.holders.availableFor(context)) return null;
    try {
      const activity = await this.holders.forStock(stock, context);
      const h = activity.output;
      if (!h.available) return null;
      const growth = (n: number | null) =>
        n === null ? '—' : (n > 0 ? '+' : '') + n + '%';
      const top10 = h.distribution
        ? ` · top 10 hold ${h.distribution.top10Pct}% of supply`
        : '';
      return {
        output: h,
        modelOutput: activity.modelOutput,
        line: `${h.symbol ?? h.mint} on Solana · ${h.holderCount.toLocaleString('en-US')} wallets · 7d ${growth(h.holderGrowth7dPct)} · 30d ${growth(h.holderGrowth30dPct)}${top10}. CoinGecko beta, ${h.dataQuality}, ${h.sourceUpdatedAt ?? h.asOfDay}. Counts include dust and custody wallets and do not represent company shareholders.`,
      };
    } catch (error) {
      this.warn('holders', stock, error);
      return null;
    }
  }

  private warn(section: string, stock: Stock, error: unknown) {
    this.log.warn({
      assetId: stock.id,
      section,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}
