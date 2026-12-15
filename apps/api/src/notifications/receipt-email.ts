import { actions, emailShell, footerLink, rows, stats } from './email-layout';

/** A verified fill, copied into the job when the trade was recorded. */
export type ReceiptEmailFacts = {
  executionId: string;
  wallet: string;
  ticker: string;
  side: 'buy' | 'sell';
  stockAmount: string;
  usdNotional: string;
  executionPriceUsd: string;
  tokenMint: string;
  transactionSignature: string;
  blockTime: string;
  /** The person's own time zone from their preferences. */
  timeZone?: string | null;
  network: 'mainnet' | 'devnet';
};

const usd = (value: string, digits = 2) => {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: Math.max(2, digits),
      }).format(amount)
    : value;
};

const shares = (value: string) => {
  const amount = Number(value);
  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(
        amount,
      )
    : value;
};

const short = (value: string) =>
  value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;

function settledAt(iso: string, zone: string | null | undefined) {
  const at = new Date(iso);
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    })
      .format(at)
      .replace(/[\u202f\u00a0]/g, ' ');
  try {
    return format(zone || 'America/New_York');
  } catch {
    // An unknown stored zone falls back to Eastern, the market's clock.
    return format('America/New_York');
  }
}

export function solscanUrl(signature: string, network: 'mainnet' | 'devnet') {
  const url = new URL(`https://solscan.io/tx/${encodeURIComponent(signature)}`);
  if (network === 'devnet') url.searchParams.set('cluster', 'devnet');
  return url.href;
}

/** A receipt for one confirmed trade. Facts only: no advice, no returns. */
export function receiptEmail(
  facts: ReceiptEmailFacts,
  app: string,
  settings: string,
  stop: string,
) {
  const bought = facts.side === 'buy';
  const amount = `${shares(facts.stockAmount)} ${facts.ticker}`;
  const value = usd(facts.usdNotional);
  const when = settledAt(facts.blockTime, facts.timeZone);
  const solscan = solscanUrl(facts.transactionSignature, facts.network);
  const subject = `You ${bought ? 'bought' : 'sold'} ${facts.ticker} · ${value}`;
  const summary = bought
    ? `You bought ${amount} for ${value}.`
    : `You sold ${amount} for ${value}.`;
  const details = [
    { label: 'Price per share', value: usd(facts.executionPriceUsd, 4) },
    { label: 'Token', value: short(facts.tokenMint) },
    { label: 'Wallet', value: short(facts.wallet) },
    { label: 'Settled', value: when },
  ];
  const text = [
    `${summary} It settled on Solana.`,
    details.map(({ label, value }) => `${label}: ${value}`).join('\n'),
    `Transaction: ${solscan}`,
    `Open Oren: ${new URL('/app', app).href}`,
    'A record of a trade you signed. Not investment advice.',
    `Email preferences: ${settings}\nTurn off trade receipts: ${stop}`,
  ].join('\n\n');
  const html = emailShell({
    origin: app,
    subject,
    preheader: `${summary} It settled on Solana.`,
    scene: 'valley',
    statement: `You ${bought ? 'bought' : 'sold'} ${facts.ticker}.`,
    payoff: 'It settled on Solana.',
    content: [
      stats(
        bought
          ? [
              { label: 'You paid', value },
              { label: 'You received', value: amount },
            ]
          : [
              { label: 'You sold', value: amount },
              { label: 'You received', value },
            ],
      ),
      rows(details),
      actions(
        { label: 'View in Oren', href: new URL('/app', app).href },
        { label: 'See it on Solscan', href: solscan },
      ),
    ].join(''),
    reason: 'A record of a trade you signed. Not investment advice.',
    links: [
      footerLink('Email preferences', settings),
      footerLink('Turn off trade receipts', stop),
    ],
  });
  return { subject, text, html };
}
