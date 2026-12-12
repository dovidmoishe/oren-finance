import { formatNumber, formatSignedPercent } from '@/components/ui';

export function formatSignal(value: number | undefined, locale: string) {
  return formatNumber(value, locale, 1);
}

export function formatPercentSignal(value: number | undefined, locale: string) {
  return formatSignedPercent(value, locale, { maximumFractionDigits: 1 });
}
