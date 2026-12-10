import { Injectable } from '@nestjs/common';
import { NewsService } from '../../../news/news.service';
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
export class GetStockNewsTool implements AgentTool {
  readonly name = 'getStockNews';
  readonly activity = {
    running: 'Reading the news',
    done: 'Read the news',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Get recent headlines for a canonical stock. Headlines are not writer opinions or sentiment. Do not use this to answer what people or writers are saying.',
    { assetIdOrTicker: stringSchema },
  );

  constructor(
    private readonly stocks: AgentStockResolver,
    private readonly news: NewsService,
  ) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const stock = await this.stocks.resolve(required(input, 'assetIdOrTicker'));
    const feed = await this.news.getEquityNews(stock.id);
    return { output: feed.items };
  }
}
