import { Injectable } from '@nestjs/common';
import { IntelligenceService } from '../../../intelligence/intelligence.service';
import { opportunitiesModelOutput } from '../../agent-reply';
import {
  nullableNumberSchema,
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { optionalNumber } from '../tool-input';

@Injectable()
export class FindOpportunitiesTool implements AgentTool {
  readonly name = 'findOpportunities';
  readonly activity = {
    running: 'Scanning for setups',
    done: 'Scanned for setups',
  };
  readonly paid = true;
  readonly definition = tool(
    this.name,
    'Find stocks ranked by Oren opportunityScore, which is momentum, trend, and trading activity. This is not market sentiment and not a writer opinion. Do not call the score sentiment. If the user asked for sentiment or what people are saying, do not use this tool as the answer.',
    {
      minScore: nullableNumberSchema,
      limit: nullableNumberSchema,
    },
  );

  constructor(private readonly intelligence: IntelligenceService) {}

  async execute(input: ToolInput): Promise<AgentToolResult> {
    const opportunities = await this.intelligence.getOpportunities({
      minScore: optionalNumber(input, 'minScore'),
      limit: optionalNumber(input, 'limit'),
    });
    return {
      output: opportunities,
      modelOutput: opportunitiesModelOutput(opportunities),
      artifact: { type: 'opportunities', data: opportunities },
    };
  }
}
