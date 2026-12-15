import { Injectable } from '@nestjs/common';
import { VaultService } from '../../../vault/vault.service';
import type {
  AgentTool,
  AgentToolContext,
  AgentToolResult,
  ToolInput,
} from '../agent-tool';
import { connectedWallet, required } from '../tool-input';

/** Dispatched by the server for a reviewed unlock; never offered to the model. */
@Injectable()
export class PrepareUnlockTool implements AgentTool {
  readonly name = 'prepareUnlock';
  readonly activity = {
    running: 'Preparing the unlock',
    done: 'Prepared the unlock',
  };

  constructor(private readonly vault: VaultService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const prepared = await this.vault.prepareUnlock({
      action: 'unlock',
      wallet: connectedWallet(context),
      lockAddress: required(input, 'lockAddress'),
    });
    return {
      output: prepared,
      artifact: { type: 'prepared_unlock', data: prepared },
    };
  }
}
