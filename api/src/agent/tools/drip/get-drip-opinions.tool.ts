import { Injectable } from '@nestjs/common';
import type { DripCaller } from '../../../drip/drip-access';
import { DripService } from '../../../drip/drip.service';
import {
  DRIP_OPINION_RETURN_MAX,
  type DripOpinionFilter,
} from '../../../drip/drip.types';
import { dripOpinionsModelOutput } from '../../agent-reply';
import {
  nullableNumberSchema,
  nullableStringSchema,
  stringSchema,
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import {
  clampLimit,
  optionalNumber,
  optionalString,
  required,
} from '../tool-input';

@Injectable()
export class GetDripOpinionsTool implements AgentTool {
  readonly name = 'getDripOpinions';
  readonly activity = {
    running: 'Reading Drip opinions',
    done: 'Read Drip opinions',
  };
  readonly definition = tool(
    this.name,
    'First tool for what people or writers are saying, sentiment, or opinions about one stock. Call it before news or technical analysis, even if the user does not name Drip. Pass stance BEARISH or BULLISH, author, or action to filter; omit them for the whole window. Each returned item includes the writer, source label, date, quote or summary, and link — use those texts to explain themes or list posts. Do not ask permission before calling. Sources can be X posts, newsletters, articles, Substack, or podcasts; use each item source label, and do not call the feed Substack or podcast opinions. Pass an Oren ticker, asset id, or xStock symbol such as TSLAx. Counts cover the deduped window (or the filter). These are opinions, not facts or financial advice. If the result is unavailable or empty, say Drip is not available or returned no writer opinions. Do not substitute Oren technical analysis or headlines and call that Drip.',
    {
      assetIdOrTicker: stringSchema,
      limit: nullableNumberSchema,
      stance: {
        type: ['string', 'null'],
        enum: ['BULLISH', 'BEARISH', 'NEUTRAL', null],
      },
      author: nullableStringSchema,
      action: nullableStringSchema,
    },
  );

  constructor(private readonly drip: DripService) {}

  availableFor(caller: DripCaller): boolean {
    return this.drip.enabledFor(caller);
  }

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const filter = opinionFilter(input);
    const limit = clampLimit(
      optionalNumber(input, 'limit'),
      DRIP_OPINION_RETURN_MAX,
      DRIP_OPINION_RETURN_MAX,
    );
    const opinions = filter
      ? await this.drip.getOpinions(
          required(input, 'assetIdOrTicker'),
          limit,
          context,
          filter,
        )
      : await this.drip.getOpinions(
          required(input, 'assetIdOrTicker'),
          limit,
          context,
        );
    return {
      output: opinions,
      modelOutput: dripOpinionsModelOutput(opinions),
    };
  }
}

function opinionFilter(input: ToolInput): DripOpinionFilter | undefined {
  const stance = optionalString(input, 'stance')?.toUpperCase();
  const author = optionalString(input, 'author');
  const action = optionalString(input, 'action');
  const filter: DripOpinionFilter = {};
  if (stance === 'BULLISH' || stance === 'BEARISH' || stance === 'NEUTRAL') {
    filter.stance = stance;
  }
  if (author) filter.author = author;
  if (action) filter.action = action;
  return filter.stance || filter.author || filter.action ? filter : undefined;
}
