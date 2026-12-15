const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function money(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  // Rounds first, so a value under half a cent never shows as -$0.00.
  return usd.format(Math.round(value * 100) / 100 || 0);
}

export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 100) / 100;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '';
  return `${sign}${Math.abs(rounded).toFixed(2)}%`;
}

export function shares(value: number): string {
  if (!Number.isFinite(value)) return '—';
  if (value > 0 && value < 0.000001) return '<0.000001 sh';
  const digits = value >= 100 ? 2 : value >= 1 ? 4 : 6;
  return `${Number(value.toFixed(digits))} sh`;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Drops control characters, so text from elsewhere can't move the cursor or retitle the window. */
export function printable(value: string): string {
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '');
}

/** Raw token units to a decimal number, without float drift for the integer part. */
export function fromRaw(raw: string, decimals: number): number {
  const digits = raw.replace(/^0+/, '').padStart(decimals + 1, '0');
  return Number(`${digits.slice(0, -decimals || undefined)}.${decimals ? digits.slice(-decimals) : '0'}`);
}

export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Parses what a person types as an amount: "$1,250.50", "12.5". Null when it isn't one. */
export function parseAmount(input: string): number | null {
  const cleaned = input.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}
