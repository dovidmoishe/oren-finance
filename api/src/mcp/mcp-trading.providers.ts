import type { FactoryProvider } from '@nestjs/common';
import type { Connection } from '@solana/web3.js';
import { SOLANA_CONNECTION } from '../alchemy/solana-connection';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { APP_ENV, DRIZZLE } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import type { Database } from '../database/database.provider';
import { ApprovalRpc } from '../execution/approval-rpc.service';
import { ApiTradeAuthorization } from '../mcp-auth/api-trade-authorization';
import { SignerGateClient } from '../mcp-auth/signer-gate.client';
import { TokensService } from '../tokens/tokens.service';
import { MCP_OAUTH_RUNTIME, type McpOAuth } from './mcp-oauth.provider';
import { McpSettings } from './mcp-settings';

export const apiTradeAuthorizationProvider: FactoryProvider<ApiTradeAuthorization> =
  {
    provide: ApiTradeAuthorization,
    inject: [
      DRIZZLE,
      PrivyWalletAuth,
      APP_ENV,
      McpSettings,
      TokensService,
      ApprovalRpc,
      SOLANA_CONNECTION,
    ],
    useFactory: (
      db: Database,
      auth: PrivyWalletAuth,
      env: AppEnv,
      settings: McpSettings,
      tokens: TokensService,
      rpc: ApprovalRpc,
      connection: Connection,
    ) =>
      new ApiTradeAuthorization({
        db,
        auth,
        appId: env.PRIVY_APP_ID ?? '',
        ...settings.delegatedAccess,
        buysEnabled: env.MCP_DELEGATED_BUYS_ENABLED,
        sellsEnabled: env.MCP_DELEGATED_SELLS_ENABLED,
        gasSponsorship: env.PRIVY_MCP_GAS_SPONSORSHIP,
        simulationPayer: env.PRIVY_GAS_SIMULATION_PAYER,
        signerQuorumId: env.PRIVY_MCP_SIGNER_QUORUM_ID ?? '',
        signerPolicyId: env.PRIVY_MCP_SIGNER_POLICY_ID,
        tokens,
        rpc,
        connection,
      }),
  };

/**
 * The signer gate client for grant enrollment and revocation, or null when
 * MCP OAuth is off or the gate is not configured. Revoking stays possible
 * while delegated trades are switched off; see `DELEGATED_TRADE_GATE`.
 */
export const GRANT_GATE = Symbol('GRANT_GATE');
export type GrantGate = SignerGateClient | null;

export const grantGateProvider: FactoryProvider<GrantGate> = {
  provide: GRANT_GATE,
  inject: [MCP_OAUTH_RUNTIME, APP_ENV, ApiTradeAuthorization],
  useFactory: (
    oauth: McpOAuth,
    env: AppEnv,
    authorization: ApiTradeAuthorization,
  ) =>
    oauth && env.SIGNER_GATE_URL && env.SIGNER_GATE_API_TOKEN
      ? new SignerGateClient(
          env.SIGNER_GATE_URL,
          env.SIGNER_GATE_API_TOKEN,
          env.PRIVY_MCP_SIGNER_PRIVATE_KEY ?? '',
          authorization,
        )
      : null,
};

/** The gate for enrolling and executing: null unless delegated trades are on. */
export const DELEGATED_TRADE_GATE = Symbol('DELEGATED_TRADE_GATE');

export const delegatedTradeGateProvider: FactoryProvider<GrantGate> = {
  provide: DELEGATED_TRADE_GATE,
  inject: [GRANT_GATE, McpSettings],
  useFactory: (gate: GrantGate, settings: McpSettings) =>
    settings.tradesEnabled ? gate : null,
};
