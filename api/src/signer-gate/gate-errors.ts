/** Ops halted delegated signing (signing_controls). Nothing is signed or sent. */
export class SigningHaltedError extends Error {
  constructor() {
    super('Delegated signing is halted');
    this.name = 'SigningHaltedError';
  }
}

/** The grant was revoked, expired or changed between the check and the claim. */
export class DelegationInactiveError extends Error {
  constructor() {
    // Message is mapped to `inactive_delegation` by gateFailureCode.
    super('Delegation is inactive or exceeds owner-only limits');
    this.name = 'DelegationInactiveError';
  }
}
