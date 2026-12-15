import { receiptEmail, type ReceiptEmailFacts } from './receipt-email';

const facts: ReceiptEmailFacts = {
  executionId: '00000000-0000-4000-8000-000000000000',
  wallet: '7xKpQm2b4n8RtYwZ3cVfJh6LsD9eA1uGo5iP0qWfQa',
  ticker: 'NVDA',
  side: 'sell',
  stockAmount: '1.5',
  usdNotional: '275.07',
  executionPriceUsd: '183.38',
  tokenMint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  transactionSignature: 'sig<1>',
  blockTime: '2026-12-07T14:32:10.000Z',
  timeZone: 'Not/AZone',
  network: 'devnet',
};

describe('receiptEmail', () => {
  const email = receiptEmail(
    facts,
    'https://oren.example',
    'https://oren.example/app/settings/preferences',
    'https://api.oren.example/stop',
  );

  it('describes a sale in plain words with the settled time', () => {
    expect(email.subject).toBe('You sold NVDA · $275.07');
    expect(email.text).toContain('You sold 1.5 NVDA for $275.07.');
    // An unknown time zone falls back to New York time.
    expect(email.text).toContain('Settled: Dec 7, 2026, 9:32 AM EST');
    expect(email.html).toContain('You sold NVDA.');
  });

  it('links the devnet transaction and escapes untrusted values', () => {
    expect(email.html).toContain(
      'https://solscan.io/tx/sig%3C1%3E?cluster=devnet',
    );
    expect(email.html).not.toContain('sig<1>');
    expect(email.html).toContain('href="https://api.oren.example/stop"');
  });

  it('keeps to the brand rules', () => {
    for (const body of [email.text, email.html]) {
      expect(body).not.toMatch(/—|profit|guarantee|best price/i);
    }
    expect(email.html).toContain('https://oren.example/email/valley.jpg');
  });
});
