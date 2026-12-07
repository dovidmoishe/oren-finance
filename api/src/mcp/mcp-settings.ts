import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { delegatedUserAllowed } from '../mcp-auth/delegated-access';

/** The delegated-trading switches, read once from the validated config. */
@Injectable()
export class McpSettings {
  readonly tradesEnabled: boolean;
  readonly buysEnabled: boolean;
  readonly sellsEnabled: boolean;
  readonly signerPolicyId?: string;
  readonly delegatedAccess: {
    publicAccess: boolean;
    allowedUsers: ReadonlySet<string>;
  };

  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.tradesEnabled = env.MCP_DELEGATED_TRADES_ENABLED;
    this.buysEnabled = env.MCP_DELEGATED_BUYS_ENABLED;
    this.sellsEnabled = env.MCP_DELEGATED_SELLS_ENABLED;
    this.signerPolicyId = env.PRIVY_MCP_SIGNER_POLICY_ID;
    this.delegatedAccess = {
      publicAccess: env.MCP_DELEGATED_TRADES_PUBLIC,
      allowedUsers: new Set(env.MCP_DELEGATED_TRADES_ALLOWED_USERS),
    };
  }

  userAllowed(userId: string): boolean {
    return delegatedUserAllowed(this.delegatedAccess, userId);
  }

  /** Whether the delegation's signer policy is the one this server enforces. */
  policyCurrent(policyId: string): boolean {
    return !this.signerPolicyId || policyId === this.signerPolicyId;
  }
}
