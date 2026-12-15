import type { PrivyClient } from '@privy-io/node';
import type { Connection } from '@solana/web3.js';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import type { Database } from '../database/database.provider';
import type { ApprovalRpc } from '../execution/approval-rpc.service';
import type { JupiterClient } from '../execution/jupiter/jupiter.client';
import type { TokensService } from '../tokens/tokens.service';

export interface SignerGateConfig {
  enabled: boolean;
  appId: string;
  appSecret: string;
  apiPublicKeyDerBase64: string;
  gatePrivateKeyDerBase64: string;
  signerQuorumId: string;
  policyId: string;
  policyOwnerId: string;
  policyHash: string;
  allowedUsers: Set<string>;
  publicAccess?: boolean;
  buysEnabled: boolean;
  sellsEnabled: boolean;
  gasSponsorship?: boolean;
  simulationPayer?: string;
}

export interface SignerGateDependencies {
  db: Database;
  jupiter: JupiterClient;
  tokens: TokensService;
  rpc: ApprovalRpc;
  connection: Connection;
  privy: PrivyClient;
  auth: PrivyWalletAuth;
}
