import type { PrivyClient } from '@privy-io/node';
import {
  grantDurationMatches,
  grantExpired,
  HOUR_MS,
  MAX_GRANT_HOURS,
} from '../mcp-auth/grant-duration';
import { sameGrantTerms, type OwnerProof } from '../mcp-auth/grant-owner-proof';
import { isGrantUsdAmount } from '../mcp-auth/grant-spend-limits';
import type { DelegationGuard } from './delegation-guard';
import { grantSpendLimits } from './gate-policy';
import { signingPolicyExpiresAt } from './policy-stock-coverage';
import type { GateGrantRepository } from './gate-grant.repository';
import type { Delegation } from './signer-gate.repository';
import type { SignerGateConfig } from './signer-gate.types';

export interface GrantSettings {
  allowSell: boolean;
  perTradeUsd: number;
  dailyUsd: number;
  maxSlippageBps: number;
  durationHours: number | null;
}

function preparedView(delegation: Delegation) {
  return {
    delegationId: delegation.id,
    wallet: delegation.wallet,
    signerId: delegation.signerId,
    policyId: delegation.policyId,
    perTradeUsd: delegation.perTradeLimitUsd,
    dailyUsd: delegation.dailyLimitUsd,
    maxSlippageBps: delegation.maxSlippageBps,
    allowSell: delegation.allowSell,
    expiresAt: delegation.expiresAt?.toISOString() ?? null,
  };
}

/** Pure: owner-only bounds every grant must stay inside. */
export function grantTermsWithinBounds(
  config: Pick<SignerGateConfig, 'buysEnabled' | 'sellsEnabled'>,
  settings: GrantSettings,
) {
  return (
    config.buysEnabled &&
    (!settings.allowSell || config.sellsEnabled) &&
    isGrantUsdAmount(settings.perTradeUsd) &&
    isGrantUsdAmount(settings.dailyUsd) &&
    settings.dailyUsd >= settings.perTradeUsd &&
    Number.isInteger(settings.maxSlippageBps) &&
    settings.maxSlippageBps >= 1 &&
    settings.maxSlippageBps <= 50
  );
}

/** Enrollment: prepare, activate and revoke a signer grant. */
export class GateGrants {
  constructor(
    private readonly config: SignerGateConfig,
    private readonly repository: GateGrantRepository,
    private readonly guard: DelegationGuard,
    private readonly privy: PrivyClient,
  ) {}

  async grantLimits() {
    const policy = await this.guard.verifyPolicy();
    const expiresAt = signingPolicyExpiresAt(policy);
    const spendLimits = grantSpendLimits(policy, this.config.sellsEnabled);
    return expiresAt === null
      ? { untilRevoked: true, spendLimits }
      : {
          spendLimits,
          maxDurationHours: Math.max(
            0,
            Math.min(
              MAX_GRANT_HOURS,
              Math.floor((expiresAt - Date.now()) / HOUR_MS),
            ),
          ),
        };
  }

  async prepareGrant(proof: OwnerProof, settings: GrantSettings) {
    const owner = await this.guard.browserOwner(proof, 'prepare');
    if (
      !owner.terms ||
      owner.signerId !== this.config.signerQuorumId ||
      owner.policyId !== this.config.policyId ||
      owner.terms.perTradeUsd !== settings.perTradeUsd.toFixed(6) ||
      owner.terms.dailyUsd !== settings.dailyUsd.toFixed(6) ||
      owner.terms.maxSlippageBps !== settings.maxSlippageBps ||
      owner.terms.allowSell !== settings.allowSell ||
      !grantDurationMatches(
        owner.terms.expiresAt,
        settings.durationHours,
        owner.issuedAt,
      )
    )
      throw new Error('Grant differs from wallet-authorized terms');
    if (!grantTermsWithinBounds(this.config, settings))
      throw new Error('Grant terms exceed the owner-only limits');
    const expiresAt =
      owner.terms.expiresAt === null ? null : new Date(owner.terms.expiresAt);
    const policy = await this.guard.verifyPolicy();
    const limits = grantSpendLimits(policy, this.config.sellsEnabled);
    if (
      settings.perTradeUsd > limits.maxPerTradeUsd ||
      settings.dailyUsd > limits.maxDailyUsd
    )
      throw new Error('Grant exceeds the signing policy spend limits');
    const policyExpiry = signingPolicyExpiresAt(policy);
    if (
      policyExpiry !== null &&
      (expiresAt === null || expiresAt.getTime() > policyExpiry)
    )
      throw new Error('Grant duration exceeds the signing policy expiry');
    const open = await this.repository.findOpenDelegation(owner);
    if (open?.status === 'active' && !grantExpired(open.expiresAt))
      throw new Error('Wallet already has an active delegation');
    if (open?.status === 'pending_signer' && !grantExpired(open.expiresAt)) {
      if (
        open.id !== owner.delegationId ||
        open.perTradeLimitUsd !== owner.terms.perTradeUsd ||
        open.dailyLimitUsd !== owner.terms.dailyUsd ||
        open.maxSlippageBps !== owner.terms.maxSlippageBps ||
        open.allowSell !== owner.terms.allowSell ||
        (open.expiresAt?.toISOString() ?? null) !== owner.terms.expiresAt
      )
        throw new Error('Pending grant has different signed terms');
      return preparedView(open);
    }
    // An expired grant still holds the wallet's open slot until it is closed.
    if (open) await this.repository.expireDelegation(open.id);
    const wallet = await this.privy.wallets().get(owner.walletId);
    if (
      wallet.address !== owner.wallet ||
      wallet.chain_type !== 'solana' ||
      !Array.isArray(wallet.additional_signers) ||
      wallet.additional_signers.length !== 0
    )
      throw new Error('Wallet has other signers; enrollment is unavailable');
    const delegation = await this.repository.insertDelegation(
      {
        id: owner.delegationId,
        userId: owner.userId,
        walletId: owner.walletId,
        wallet: owner.wallet,
        signerId: this.config.signerQuorumId,
        policyId: this.config.policyId,
        policyHash: this.config.policyHash,
        policyTier: settings.allowSell ? 2 : 1,
        allowSell: settings.allowSell,
        perTradeLimitUsd: settings.perTradeUsd.toFixed(6),
        dailyLimitUsd: settings.dailyUsd.toFixed(6),
        maxSlippageBps: settings.maxSlippageBps,
        expiresAt,
      },
      {
        userId: owner.userId,
        walletId: owner.walletId,
        eventType: 'delegation_prepared',
        details: { allowSell: settings.allowSell },
      },
    );
    return { ...preparedView(delegation), wallet: owner.wallet };
  }

  async activateGrant(proof: OwnerProof, delegationId: string) {
    const owner = await this.guard.browserOwner(proof, 'activate');
    const delegation = await this.repository.findOwnedDelegation(
      delegationId,
      owner,
    );
    if (
      delegation?.status === 'active' &&
      !grantExpired(delegation.expiresAt) &&
      sameGrantTerms(owner, delegation)
    ) {
      await this.guard.verifyPrivySigner(delegation);
      return {
        active: true,
        delegationId,
        expiresAt: delegation.expiresAt?.toISOString() ?? null,
      };
    }
    if (
      !delegation ||
      delegation.status !== 'pending_signer' ||
      grantExpired(delegation.expiresAt) ||
      !sameGrantTerms(owner, delegation)
    )
      throw new Error('Pending delegation unavailable');
    await this.guard.verifyPrivySigner(delegation);
    const updated = await this.repository.activateDelegation(delegation.id, {
      userId: owner.userId,
      walletId: owner.walletId,
      delegationId,
      eventType: 'delegation_activated',
      details: {},
    });
    if (!updated) throw new Error('Delegation activation changed');
    return {
      active: true,
      delegationId,
      expiresAt: updated.expiresAt?.toISOString() ?? null,
    };
  }

  async revokeGrant(proof: OwnerProof, delegationId: string) {
    const owner = await this.guard.browserOwner(proof, 'revoke', false);
    if (owner.delegationId !== delegationId)
      throw new Error('Revocation targets a different grant');
    if (
      !(await this.repository.revokeDelegation(
        delegationId,
        owner,
        'browser_owner',
      ))
    )
      throw new Error('Delegation unavailable');
    return { revoked: true, removeAllWalletSignersInBrowser: true };
  }
}
