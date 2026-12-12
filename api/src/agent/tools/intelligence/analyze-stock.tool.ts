import { GetHolderActivityTool } from './get-holder-activity.tool';
import { Injectable, Logger } from '@nestjs/common';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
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

@Injectable()
export class AnalyzeStockTool implements AgentTool {
  readonly name = 'analyzeStock';
  readonly activity = {
    running: 'Running the analysis',
    done: 'Ran the analysis',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    "Get Oren's own plain-English technical read for a stock, plus a details block of the deterministic numbers (score, RSI, MACD, levels, limit zones). This is Oren analysis, not Drip and not a writer opinion. Explain the plain read. Do not invent prices or a buy/sell call, and do not attribute this read to Drip or Drip Stack. Do not use this for a company report, fundamentals, what a company does, or sentiment.",
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly intelligence: IntelligenceService,
    private readonly holders: GetHolderActivityTool,
  ) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    const analysis = await this.intelligence.getAnalysis(stock.id);
    const model = analysisModelOutput(analysis);
    if (this.holders.availableFor(context)) {
      try {
        const activity = await this.holders.forStock(stock);
        const h = activity.output;
        if (h.available) {
          const growth = (n: number | null) =>
            n === null ? '—' : (n > 0 ? '+' : '') + n + '%';
          const line = `${h.symbol ?? h.mint} on Solana · ${h.holderCount.toLocaleString('en-US')} wallets · 7d ${growth(h.holderGrowth7dPct)} · 30d ${growth(h.holderGrowth30dPct)}. CoinGecko beta, ${h.dataQuality}, ${h.sourceUpdatedAt ?? h.asOfDay}. Counts include dust and custody wallets and do not represent company shareholders.`;
          return {
            output: { ...analysis, holders: h },
            modelOutput: {
              ...model,
              details: [model.details, line].filter(Boolean).join('\n\n'),
              holders: activity.modelOutput,
            },
            artifact: { type: 'analysis', data: analysis },
          };
        }
      } catch (error) {
        Logger.warn(
          {
            assetId: stock.id,
            error: error instanceof Error ? error.name : 'unknown',
          },
          AnalyzeStockTool.name,
        );
      }
    }
    return {
      output: analysis,
      modelOutput: model,
      artifact: { type: 'analysis', data: analysis },
    };
  }
}
