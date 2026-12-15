import type { PrivyClient } from '@privy-io/node';
import type { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { delegatedUserAllowed } from '../mcp-auth/delegated-access';
import { grantExpired, MAX_GRANT_MS } from '../mcp-auth/grant-duration';
import {
  verifyOwnerProof,
  type OwnerMessage,
  type OwnerProof,
} from '../mcp-auth/grant-owner-proof';
import { usdMicros } from '../mcp-auth/trade-budget';
import {
  gatePolicyFingerprint,
  gatePolicyRulesValid,
  grantSpendLimits,
  type PrivyPolicy,
} from './gate-policy';
import { DelegationInactiveError } from './gate-errors';
import { policyAllowsStock } from './policy-stock-coverage';
import type {
  Delegation,
  Intent,
  SignerGateRepository,
} from './signer-gate.repository';
import type { SignerGateConfig } from './signer-gate.types';

/**
 * Checks that a delegation is still what the owner reviewed: the Privy
 * policy, the wallet's single added signer, the allowlist and the execute
 * connection. Read-only; claims happen in the repository.
 */
export class DelegationGuard {
  constructor(
    private readonly config: SignerGateConfig,
    private readonly repository: SignerGateRepository,
    private readonly privy: PrivyClient,
    private readonly auth: PrivyWalletAuth,
  ) {}

  async browserOwner(
    proof: OwnerProof,
    action: OwnerMessage['action'],
    requireAllowlist = true,
  ) {
    const owner = verifyOwnerProof(proof, this.config.appId, action);
    await this.auth.verifyMcpWallet(owner.userId, owner.walletId, owner.wallet);
    if (requireAllowlist && !delegatedUserAllowed(this.config, owner.userId))
      throw new Error('User is not allowlisted for delegated trading');
    return owner;
  }

  async verifyPolicy() {
    const policy = await this.privy.policies().get(this.config.policyId);
    if (
      policy.owner_id !== this.config.policyOwnerId ||
      policy.chain_type !== 'solana' ||
      !gatePolicyRulesValid(policy, this.config.sellsEnabled) ||
      gatePolicyFingerprint(policy) !== this.config.policyHash
    )
      throw new Error('Privy policy differs from owner-reviewed terms');
    return policy;
  }

  async verifyPrivySigner(
    delegation: Delegation,
    stockMint?: string,
  ): Promise<PrivyPolicy> {
    if (
      delegation.signerId !== this.config.signerQuorumId ||
      delegation.policyId !== this.config.policyId ||
      delegation.policyHash !== this.config.policyHash
    )
      throw new Error(
        'Delegated signer or policy differs from the gate configuration',
      );
    const wallet = await this.privy.wallets().get(delegation.walletId);
    const signer = wallet.additional_signers?.[0];
    if (
      wallet.address !== delegation.wallet ||
      wallet.chain_type !== 'solana' ||
      wallet.additional_signers?.length !== 1 ||
      !signer ||
      signer.signer_id !== delegation.signerId ||
      signer.override_policy_ids?.length !== 1 ||
      signer.override_policy_ids[0] !== delegation.policyId
    )
      throw new Error('Privy wallet signer state changed');
    const policy = await this.privy.policies().get(delegation.policyId);
    if (
      policy.owner_id !== this.config.policyOwnerId ||
      policy.chain_type !== 'solana' ||
      gatePolicyFingerprint(policy) !== this.config.policyHash ||
      !gatePolicyRulesValid(policy, this.config.sellsEnabled)
    )
      throw new Error('Privy signer policy changed');
    if (stockMint && !policyAllowsStock(policy, stockMint))
      throw new Error('Stock mint is outside the delegated policy allowlist');
    const limits = grantSpendLimits(policy, this.config.sellsEnabled);
    if (
      usdMicros(delegation.perTradeLimitUsd) >
        usdMicros(limits.maxPerTradeUsd.toFixed(6)) ||
      usdMicros(delegation.dailyLimitUsd) >
        usdMicros(limits.maxDailyUsd.toFixed(6))
    )
      throw new Error('Grant exceeds the signing policy spend limits');
    return policy;
  }

  private delegationUsable(intent: Intent, delegation: Delegation | undefined) {
    return (
      !!delegation &&
      delegation.status === 'active' &&
      !grantExpired(delegation.expiresAt) &&
      delegatedUserAllowed(this.config, intent.userId) &&
      !(intent.side === 'buy' && !this.config.buysEnabled) &&
      !(
        intent.side === 'sell' &&
        (!this.config.sellsEnabled || !delegation.allowSell)
      ) &&
      !(
        delegation.expiresAt !== null &&
        delegation.expiresAt.getTime() - delegation.createdAt.getTime() >
          MAX_GRANT_MS
      )
    );
  }

  /** The intent, its active delegation and the verified Privy policy. */
  async ownedState(intentId: string) {
    const intent = await this.repository.findIntent(intentId);
    if (!intent || !intent.delegationId || intent.mode !== 'delegated')
      throw new Error('Delegated intent unavailable');
    const delegation = await this.repository.findIntentDelegation(intent);
    if (!delegation || !this.delegationUsable(intent, delegation))
      throw new DelegationInactiveError();
    const connection = await this.repository.findExecuteConnection(
      intent,
      delegation.walletId,
    );
    if (
      !connection ||
      !connection.scopes.split(/\s+/).includes('oren.trade.execute') ||
      !delegation.activatedAt ||
      connection.createdAt <= delegation.activatedAt
    )
      throw new Error('A newly consented execute connection is required');
    await this.auth.verifyMcpWallet(
      intent.userId,
      delegation.walletId,
      intent.wallet,
    );
    const policy = await this.verifyPrivySigner(
      delegation,
      intent.stockMint ?? undefined,
    );
    return { intent, delegation, policy };
  }
}
