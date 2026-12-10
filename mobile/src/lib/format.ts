const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
export function formatUsd(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  if (value > 0 && value < 0.01) return '<$0.01'
  return usd.format(value)
}

/** $2.1M style. Written by hand because Hermes ignores Intl's compact notation. */
export function formatCompactUsd(value?: number) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const [divisor, suffix] = abs >= 1e9 ? [1e9, 'B'] : abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'K'] : [1, '']
  if (!suffix) return usd.format(value)
  const scaled = (abs / divisor).toFixed(1).replace(/\.0$/, '')
  return `${value < 0 ? '-' : ''}$${scaled}${suffix}`
}

export function formatPct(value?: number, signed = true) {
  if (value === undefined || !Number.isFinite(value)) return '—'
  const sign = signed && value > 0 ? '+' : ''
  return `${sign}${value.toFixed(2)}%`
}

export function formatAmount(value: number, maxDigits = 6) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxDigits }).format(value)
}

export const shortAddress = (address?: string) => (address ? `${address.slice(0, 4)}…${address.slice(-4)}` : '')

export function relativeTime(iso: string) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.round(hours / 24)}d`
}

/**
 * Splits a dollar amount into the whole part and the cents, so the cents can be drawn quieter
 * ("$23,531" and ".00"). Unknown amounts are "—" with no cents: unknown is not zero.
 */
export function splitUsd(value?: number): { whole: string; cents: string } {
  const text = formatUsd(value)
  const dot = text.lastIndexOf('.')
  if (text.startsWith('<') || dot < 0 || !/^\.\d{2}$/.test(text.slice(dot))) return { whole: text, cents: '' }
  return { whole: text.slice(0, dot), cents: text.slice(dot) }
}
