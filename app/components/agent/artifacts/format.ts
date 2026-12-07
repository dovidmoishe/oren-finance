import { formatNumber, formatSignedPercent } from '@/components/ui';

export function formatSignal(value: number | undefined, locale: string) {
  return formatNumber(value, locale, 1);
}

export function formatPercentSignal(value: number | undefined, locale: string) {
  return formatSignedPercent(value, locale, { maximumFractionDigits: 1 });
}

/** Bitget lists tokenized stocks as `RAAPLUSDT`; show them as `rAAPL/USDT`. */
export function formatBitgetSymbol(symbol: string): string {
  const normalized = symbol.toUpperCase();
  const base = normalized.endsWith('USDT') ? normalized.slice(0, -4) : normalized;
  const realityTicker = base.startsWith('R') ? `r${base.slice(1)}` : base;
  return normalized.endsWith('USDT') ? `${realityTicker}/USDT` : realityTicker;
}

export function formatSession(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}
