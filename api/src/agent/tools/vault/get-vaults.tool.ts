import { Injectable } from '@nestjs/common';
import { VaultService } from '../../../vault/vault.service';
import {
  tool,
  type AgentTool,
  type AgentToolContext,
  type AgentToolResult,
} from '../agent-tool';
import { connectedWallet } from '../tool-input';

@Injectable()
export class GetVaultsTool implements AgentTool {
  readonly name = 'getVaults';
  readonly activity = {
    running: 'Checking your vaults',
    done: 'Checked your vaults',
  };
  readonly definition = tool(
    this.name,
    'List indexed Oren timelock vault positions.',
    {},
  );

  constructor(private readonly vault: VaultService) {}

  async execute(
    _input: unknown,
    context: AgentToolContext,
  ): Promise<AgentToolResult> {
    const vaults = await this.vault.listVaults(connectedWallet(context));
    return {
      output: vaults,
      artifact: { type: 'vaults', data: vaults },
    };
  }
}
