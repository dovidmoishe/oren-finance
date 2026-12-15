/** `unknown` is a status this version doesn't know: shown as it is, never as signed or filled. */
export type TradePhase = 'waiting' | 'submitting' | 'confirmed' | 'failed' | 'expired' | 'unknown';

const phases: Record<string, TradePhase> = {
  browser_approval_required: 'waiting',
  prepared: 'waiting',
  awaiting_signature: 'waiting',
  open: 'waiting',
  signing: 'submitting',
  executing: 'submitting',
  signed: 'submitting',
  submitted: 'submitting',
  broadcast: 'submitting',
  pending: 'submitting',
  confirmed: 'confirmed',
  failed: 'failed',
  cancelled: 'failed',
  slippage_exceeded: 'failed',
  quote_changed: 'failed',
  funding_required: 'failed',
  expired: 'expired',
};

/** Whether the wallet has signed: true only once a signature exists. */
export function isSigned(status: string): boolean {
  return ['signed', 'submitted', 'broadcast', 'pending', 'executing', 'confirmed'].includes(status);
}

/** Where a trade the user is signing in their wallet stands. A submitted trade is not a fill. */
export function tradePhase(status: string, expiresAt: string, now = Date.now()): TradePhase {
  const phase = phases[status] ?? 'unknown';
  return phase === 'waiting' && Date.parse(expiresAt) <= now ? 'expired' : phase;
}

export function isFinal(phase: TradePhase): boolean {
  return phase === 'confirmed' || phase === 'failed' || phase === 'expired';
}
