import type { OwnerProof } from '../mcp-auth/grant-owner-proof';
import { DelegationGuard } from './delegation-guard';
import { GateGrantRepository } from './gate-grant.repository';
import { GateGrants, type GrantSettings } from './gate-grants';
import { GateReconciler } from './gate-reconciler';
import { GateSigning } from './gate-signing';
import { SignerGateRepository } from './signer-gate.repository';
import type {
  SignerGateConfig,
  SignerGateDependencies,
} from './signer-gate.types';

export {
  gatePolicyFingerprint,
  gatePolicyRulesValid,
  type PrivyPolicy,
} from './gate-policy';
export type {
  SignerGateConfig,
  SignerGateDependencies,
} from './signer-gate.types';

/**
 * The gate's one entry point. The gate never accepts an API-supplied
 * transaction, route, wallet, or digest; each job lives in its own unit:
 * enrollment (GateGrants), ownership checks (DelegationGuard), the signature
 * (GateSigning) and everything after it (GateReconciler).
 */
export class SignerGateService {
  private readonly repository: SignerGateRepository;
  private readonly guard: DelegationGuard;
  private readonly grants: GateGrants;
  private readonly reconciler: GateReconciler;
  private readonly signing: GateSigning;

  constructor(
    private readonly config: SignerGateConfig,
    deps: SignerGateDependencies,
  ) {
    this.repository = new SignerGateRepository(deps.db);
    this.guard = new DelegationGuard(
      config,
      this.repository,
      deps.privy,
      deps.auth,
    );
    this.grants = new GateGrants(
      config,
      new GateGrantRepository(deps.db),
      this.guard,
      deps.privy,
    );
    this.reconciler = new GateReconciler(this.repository, deps.rpc, deps.auth);
    this.signing = new GateSigning(
      config,
      deps,
      this.repository,
      this.reconciler,
      (intentId) => this.ownedState(intentId),
    );
  }

  private assertEnabled() {
    if (!this.config.enabled) throw new Error('Delegated signing is disabled');
  }

  /** The intent, its active delegation and the verified Privy policy. */
  private ownedState(intentId: string) {
    return this.guard.ownedState(intentId);
  }

  grantLimits() {
    this.assertEnabled();
    return this.grants.grantLimits();
  }

  prepareGrant(proof: OwnerProof, settings: GrantSettings) {
    this.assertEnabled();
    return this.grants.prepareGrant(proof, settings);
  }

  activateGrant(proof: OwnerProof, delegationId: string) {
    this.assertEnabled();
    return this.grants.activateGrant(proof, delegationId);
  }

  /** Revocation works even while signing is disabled. */
  revokeGrant(proof: OwnerProof, delegationId: string) {
    return this.grants.revokeGrant(proof, delegationId);
  }

  challenge(intentId: string, idempotencyKey: string) {
    this.assertEnabled();
    return this.signing.challenge(intentId, idempotencyKey);
  }

  slippageRetry(executionId: string) {
    this.assertEnabled();
    return this.signing.slippageRetry(executionId);
  }

  abortUnsigned(executionId: string) {
    this.assertEnabled();
    return this.signing.abortUnsigned(executionId);
  }

  complete(executionId: string, apiSignatureBase64: string) {
    this.assertEnabled();
    return this.signing.complete(executionId, apiSignatureBase64);
  }

  /** Reconcile never signs; it runs even while signing is disabled. */
  reconcile(executionId: string) {
    return this.reconciler.reconcile(executionId);
  }

  /** The out-of-band kill switch; true when it is set or its row is missing. */
  signingHalted() {
    return this.repository.signingHalted();
  }

  /** Background pass over stale waiting executions. */
  sweep() {
    return this.reconciler.sweep();
  }
}
