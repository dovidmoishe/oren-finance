import {
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';

export class RewardsDisabledError extends NotFoundException {
  override name = 'RewardsDisabledError';
}

export class AwardNotFoundError extends NotFoundException {
  override name = 'AwardNotFoundError';
  constructor() {
    super('Award not found');
  }
}

/** The award's wallet is no longer linked to the signed-in account. */
export class AwardWalletNotLinkedError extends ForbiddenException {
  override name = 'AwardWalletNotLinkedError';
  constructor() {
    super('The award wallet is no longer linked to this account');
  }
}

export class ClaimPeriodEndedError extends GoneException {
  override name = 'ClaimPeriodEndedError';
  constructor() {
    super('Claim period has ended');
  }
}
