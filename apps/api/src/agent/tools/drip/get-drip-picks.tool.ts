import { Injectable } from '@nestjs/common';
import type { DripCaller } from '../../../drip/drip-access';
import { DripService } from '../../../drip/drip.service';
import {
  DRIP_PICKS_RETURN_DEFAULT,
  DRIP_PICKS_RETURN_MAX,
} from '../../../drip/drip.types';
import { dripPicksModelOutput } from '../../agent-reply';
import {
  nullableNumberSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { clampLimit, optionalNumber } from '../tool-input';

@Injectable()
export class GetDripPicksTool implements AgentTool {
  readonly name = 'getDripPicks';
  readonly activity = {
    running: 'Checking Drip picks',
    done: 'Checked Drip picks',
  };
  readonly definition = tool(
    this.name,
    'Get the latest Drip writer stock-pick feed. Each pick has its own source label (X post, Substack, podcast, or other). Use when the user asks what writers are picking or wants fresh ideas. Returns a short cited list. These are opinions, not facts or financial advice. If the result is unavailable, say the feed could not be fetched and continue.',
    { limit: nullableNumberSchema },
  );

  constructor(private readonly drip: DripService) {}

  availableFor(caller: DripCaller): boolean {
    return this.drip.enabledFor(caller);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const picks = await this.drip.getPicks(
      clampLimit(
        optionalNumber(input, 'limit'),
        DRIP_PICKS_RETURN_DEFAULT,
        DRIP_PICKS_RETURN_MAX,
      ),
      context,
    );
    return {
      output: picks,
      modelOutput: dripPicksModelOutput(picks),
    };
  }
}
