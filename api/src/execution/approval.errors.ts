/** The RPC accepted a broadcast but reported a different signature than the one we signed. */
export class BroadcastSignatureMismatchError extends Error {
  constructor(message = 'RPC signature mismatch') {
    super(message);
    this.name = 'BroadcastSignatureMismatchError';
  }
}

/** Another request moved the approval before this one could; re-read its status. */
export class ApprovalStateChangedError extends Error {
  constructor(
    readonly approvalId: string,
    readonly to: string,
  ) {
    super(`Approval ${approvalId} changed before it could move to ${to}`);
    this.name = 'ApprovalStateChangedError';
  }
}
