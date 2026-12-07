/**
 * One class per payout failure. The worker stores `name: message` as the
 * award's issue and alerts once per `alertKey`, so one failure never hides
 * another. Messages carry ids and amounts only, never keys or signed bytes.
 */
export abstract class RewardPayoutError extends Error {
  /** Repeated failures with the same key alert the operator once. */
  get alertKey(): string {
    return this.name;
  }
}

function payoutError(name: string) {
  return class extends RewardPayoutError {
    override name = name;
  };
}

export class InvalidAwardError extends payoutError('InvalidAwardError') {}
export class RecipientOwnershipChangedError extends payoutError(
  'RecipientOwnershipChangedError',
) {}
export class TreasuryWalletChangedError extends payoutError(
  'TreasuryWalletChangedError',
) {}
export class TreasuryPolicyMismatchError extends payoutError(
  'TreasuryPolicyMismatchError',
) {}
export class UnsupportedRewardMintError extends payoutError(
  'UnsupportedRewardMintError',
) {}
export class FeeBearingRewardMintError extends payoutError(
  'FeeBearingRewardMintError',
) {}
export class PayoutQuoteUnavailableError extends payoutError(
  'PayoutQuoteUnavailableError',
) {}
export class StalePayoutQuoteError extends payoutError(
  'StalePayoutQuoteError',
) {}
export class PayoutQuoteExpiredError extends payoutError(
  'PayoutQuoteExpiredError',
) {}
/** The quote pays more than the sanity cap allows at the reference price. */
export class PayoutQuoteAboveCapError extends payoutError(
  'PayoutQuoteAboveCapError',
) {}
/** No recent Oren fill to value the stock against, so the cap cannot be checked. */
export class MissingReferencePriceError extends payoutError(
  'MissingReferencePriceError',
) {}
export class PayoutFeeUnavailableError extends payoutError(
  'PayoutFeeUnavailableError',
) {}
export class PayoutSimulationFailedError extends payoutError(
  'PayoutSimulationFailedError',
) {}
export class PayoutSignatureMismatchError extends payoutError(
  'PayoutSignatureMismatchError',
) {}
export class UnexpectedPayoutReceiptError extends payoutError(
  'UnexpectedPayoutReceiptError',
) {}
/** The finalized transfer moved a different amount than was signed. */
export class PayoutDeliveryMismatchError extends payoutError(
  'PayoutDeliveryMismatchError',
) {}

export class TreasuryShortfallError extends payoutError(
  'TreasuryShortfallError',
) {
  constructor(
    message: string,
    readonly asset: string,
  ) {
    super(message);
  }
  override get alertKey() {
    return `funding:${this.asset}`;
  }
}

/** The blockhash expired and no finalized receipt is visible yet. Never re-signed automatically. */
export class ExpiredPayoutUnconfirmedError extends payoutError(
  'ExpiredPayoutUnconfirmedError',
) {
  constructor(readonly signature: string) {
    super(`Expired payout awaiting final receipt: ${signature}`);
  }
  override get alertKey() {
    return `expired:${this.signature}`;
  }
}

/** `retry-expired` refused: the chain does not yet prove the attempt can never land. */
export class ExpiredPayoutNotProvenError extends payoutError(
  'ExpiredPayoutNotProvenError',
) {}

/** The award's issue text: the class name and our own message, or only the name for foreign errors. */
export function describePayoutFailure(error: unknown): {
  issue: string;
  alertKey: string;
} {
  if (error instanceof RewardPayoutError)
    return {
      issue: `${error.name}: ${error.message}`,
      alertKey: error.alertKey,
    };
  // Foreign messages can carry URLs with keys; keep only the class name.
  const name = error instanceof Error ? error.name : 'UnknownError';
  return {
    issue: `Payout pending verification (${name})`,
    alertKey: `verification:${name}`,
  };
}
