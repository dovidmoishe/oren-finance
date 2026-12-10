import { Injectable } from '@nestjs/common';
import { ResearchService } from '../../../research/research.service';
import { researchModelOutput } from '../../agent-reply';
import { CompanyBriefService } from '../../company-brief.service';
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
export class GetCompanyBriefTool implements AgentTool {
  readonly name = 'getCompanyBrief';
  readonly activity = {
    running: 'Reading the company brief',
    done: 'Read the company brief',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Research a public company using current cited sources. Use for general company research, earnings, business drivers, products, fundamentals, and follow-up questions about the business. Returns evidence about the company and source links.',
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly companyBrief: CompanyBriefService,
    private readonly research: ResearchService,
  ) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    const evidence = await this.companyBrief.getBrief(stock, context.signal);
    context.signal?.throwIfAborted();
    if (evidence) {
      const output = {
        ticker: stock.ticker,
        name: stock.name,
        evidence,
      };
      return {
        output,
        companySources: evidence.flatMap((part) => part.sources),
      };
    }
    // Stock research is bound to the session's user and wallet, never model args.
    if (context.userId && context.walletAddress) {
      const report = await this.research.getStock(stock.id, {
        userId: context.userId,
        walletAddress: context.walletAddress,
        email: context.email,
      });
      const output = researchModelOutput(report, { focus: 'company' });
      const companySources = output.companyReport.sources.map(
        ({ label, url }) => ({ title: label, url }),
      );
      return { output, companySources };
    }
    return {
      output: {
        ticker: stock.ticker,
        name: stock.name,
        available: false,
        reason: 'Cited public company research could not be loaded.',
      },
    };
  }
}
