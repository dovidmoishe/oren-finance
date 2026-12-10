import { Injectable } from '@nestjs/common';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
import { analysisModelOutput } from '../../agent-reply';
import {
  stringSchema,
  tool,
  type AgentTool,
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
  ) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    const analysis = await this.intelligence.getAnalysis(stock.id);
    return {
      output: analysis,
      modelOutput: analysisModelOutput(analysis),
      artifact: { type: 'analysis', data: analysis },
    };
  }
}
