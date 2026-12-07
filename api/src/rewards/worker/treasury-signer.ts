import { createHash } from 'node:crypto';
import type { PrivyClient } from '@privy-io/node';
import type { TreasurySettings } from '../../config/rewards-worker-env';
import { normalizePolicySemantics } from '../../signer-gate/policy-semantics.cjs';
import {
  TreasuryPolicyMismatchError,
  TreasuryWalletChangedError,
} from '../payout.errors';

/** The pinned Privy wallet, its single restricted signer and the exact reviewed policy. */
export async function verifyTreasurySigner(
  privy: PrivyClient,
  s: TreasurySettings,
): Promise<void> {
  const wallet = await privy.wallets().get(s.walletId);
  const signer = wallet.additional_signers?.[0];
  if (
    wallet.chain_type !== 'solana' ||
    wallet.address !== s.walletAddress ||
    wallet.owner_id !== s.ownerId ||
    wallet.owner_id === signer?.signer_id ||
    wallet.additional_signers?.length !== 1 ||
    signer?.signer_id !== s.signerId ||
    signer.override_policy_ids?.length !== 1 ||
    signer.override_policy_ids[0] !== s.policyId
  )
    throw new TreasuryWalletChangedError(
      'Treasury wallet, owner or signer changed',
    );
  const policy = await privy.policies().get(s.policyId);
  const digest = createHash('sha256')
    .update(JSON.stringify(normalizePolicySemantics(policy)))
    .digest('hex');
  if (
    policy.chain_type !== 'solana' ||
    !policy.owner_id ||
    policy.owner_id === signer.signer_id ||
    digest !== s.policySha256 ||
    !policy.rules.length ||
    policy.rules.some(
      (rule) =>
        rule.action === 'ALLOW' &&
        (rule.method !== 'signTransaction' || !rule.conditions.length),
    )
  )
    throw new TreasuryPolicyMismatchError(
      'Treasury policy differs from the reviewed policy',
    );
}
