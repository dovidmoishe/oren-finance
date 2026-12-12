import { Injectable } from '@nestjs/common';
import { VaultService } from '../../../vault/vault.service';
import type {
  AgentTool,
  AgentToolContext,
  AgentToolResult,
  ToolInput,
} from '../agent-tool';
import { connectedWallet, required, requiredNumber } from '../tool-input';

/** Dispatched by the server for a reviewed lock; never offered to the model. */
@Injectable()
export class PrepareLockTool implements AgentTool {
  readonly name = 'prepareLock';
  readonly activity = {
    running: 'Preparing the lock',
    done: 'Prepared the lock',
  };

  constructor(private readonly vault: VaultService) {}

  async execute(
    input: ToolInput,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const prepared = await this.vault.prepareLock({
      action: 'lock',
      wallet: connectedWallet(context),
      asset: required(input, 'asset'),
      amount: requiredNumber(input, 'amount'),
      unlockAt: new Date(required(input, 'unlockAt')),
    });
    return {
      output: prepared,
      artifact: { type: 'prepared_lock', data: prepared },
    };
  }
}
