/** The RPC accepted a broadcast but reported a different signature than the one we signed. */
export class BroadcastSignatureMismatchError extends Error {
  constructor(message = 'RPC signature mismatch') {
    super(message);
    this.name = 'BroadcastSignatureMismatchError';
  }
}
