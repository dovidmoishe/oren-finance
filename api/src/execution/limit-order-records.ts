import type {
  LimitOrderRecord,
  LimitOrderStatus,
} from '../../types/limit-order';
import { USDC_MINT } from '../config/constants';
import type { JupiterTriggerOrderRaw } from './jupiter/jupiter-trigger.types';

/** The fields of a Jupiter Trigger order that the order list merges. */
export type TriggerOrderView = Pick<
  JupiterTriggerOrderRaw,
  | 'orderKey'
  | 'inputMint'
  | 'outputMint'
  | 'makingAmount'
  | 'takingAmount'
  | 'openTx'
  | 'closeTx'
  | 'expiredAt'
  | 'createdAt'
  | 'updatedAt'
>;

/**
 * Merge one Jupiter order over the locally indexed record. Jupiter owns the
 * live amounts and status; the index keeps what Jupiter does not know
 * (asset, limit price, basis).
 */
export function mergeTriggerOrder(
  wallet: string,
  order: TriggerOrderView,
  existing: LimitOrderRecord | undefined,
  status: LimitOrderStatus,
): LimitOrderRecord {
  const side: 'buy' | 'sell' =
    existing?.side ?? (order.inputMint === USDC_MINT ? 'buy' : 'sell');
  return {
    id: existing?.id ?? order.orderKey,
    walletAddress: wallet,
    orderKey: order.orderKey,
    side,
    assetId: existing?.assetId,
    ticker: existing?.ticker,
    inputMint: order.inputMint,
    outputMint: order.outputMint,
    makingAmount: Number(order.makingAmount),
    takingAmount: Number(order.takingAmount),
    limitPriceUsd:
      existing?.limitPriceUsd ??
      inferLimitPriceUsd(
        side,
        Number(order.makingAmount),
        Number(order.takingAmount),
      ),
    amountUsd: existing?.amountUsd,
    status,
    basis: existing?.basis,
    openSignature: order.openTx || existing?.openSignature,
    closeSignature: order.closeTx || existing?.closeSignature,
    expiredAt: order.expiredAt
      ? new Date(Number(order.expiredAt) * 1000)
      : existing?.expiredAt,
    createdAt: existing?.createdAt ?? new Date(order.createdAt),
    updatedAt: new Date(order.updatedAt),
  };
}

/** Display-only price from UI amounts; 0 when either side is unknown. */
export function inferLimitPriceUsd(
  side: 'buy' | 'sell',
  makingAmount: number,
  takingAmount: number,
): number {
  if (!makingAmount || !takingAmount) return 0;
  return side === 'buy'
    ? makingAmount / takingAmount
    : takingAmount / makingAmount;
}

export function mapJupiterOrderStatus(status: string): LimitOrderStatus {
  const normalized = status.toLowerCase();
  if (normalized.includes('complete') || normalized.includes('filled')) {
    return 'filled';
  }
  if (normalized.includes('cancel')) return 'cancelled';
  if (normalized.includes('expir')) return 'expired';
  if (normalized.includes('fail')) return 'failed';
  return 'open';
}
