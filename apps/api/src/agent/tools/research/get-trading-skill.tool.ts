import { BadRequestException, Injectable } from '@nestjs/common';
import {
  tradingSkills,
  tradingSkillSource,
  tradingSkillVersion,
  type TradingSkillName,
} from '../../trading-skills';
import {
  tool,
  type AgentTool,
  type AgentToolResult,
  type ToolInput,
} from '../agent-tool';
import { required } from '../tool-input';

function isTradingSkill(name: string): name is TradingSkillName {
  return Object.hasOwn(tradingSkills, name);
}

@Injectable()
export class GetTradingSkillTool implements AgentTool {
  readonly name = 'getTradingSkill';
  readonly activity = {
    running: 'Reading the playbook',
    done: 'Read the playbook',
  };
  readonly definition = tool(
    this.name,
    'Read a reviewed Oren swing-trading skill and its relevant chat tools.',
    { skill: { type: 'string', enum: Object.keys(tradingSkills) } },
  );

  execute(input: ToolInput): Promise<AgentToolResult> {
    const skill = required(input, 'skill');
    if (!isTradingSkill(skill))
      return Promise.reject(new BadRequestException('Unknown trading skill'));
    const { guidance, chatTools } = tradingSkills[skill];
    return Promise.resolve({
      output: {
        skill,
        version: tradingSkillVersion,
        source: tradingSkillSource,
        guidance,
        tools: chatTools,
      },
    });
  }
}
