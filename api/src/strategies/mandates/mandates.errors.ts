import type { MandateDenial } from './mandates.types';

/** The owner has no mandate (or version, or job) by that id. Never says whether another owner does. */
export class MandateNotFoundError extends Error {
  constructor() {
    super('Mandate not found');
    this.name = 'MandateNotFoundError';
  }
}

/** The owner tried to approve or revise something that is no longer current. */
export class MandateConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MandateConflictError';
  }
}

/** The rules version is missing, not the owner's, or not a built-in. */
export class MandateStrategyError extends Error {
  constructor() {
    super('That strategy version is not available to you');
    this.name = 'MandateStrategyError';
  }
}

/**
 * A job may not run (or keep running). `reason` is a stable code; the job did
 * nothing and, when it was already running, is now failed.
 */
export class MandateDeniedError extends Error {
  constructor(
    readonly reason: MandateDenial,
    readonly mandateId: string,
  ) {
    super(`Mandate ${mandateId} denied the job: ${reason}`);
    this.name = 'MandateDeniedError';
  }
}
