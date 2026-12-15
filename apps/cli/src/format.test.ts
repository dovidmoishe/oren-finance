import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countdown, fromRaw, money, parseAmount, percent, printable, shares } from './format.ts';
import { qrCells } from './qr.ts';
import { isSigned, tradePhase } from './trade-status.ts';

test('fromRaw keeps token precision', () => {
  assert.equal(fromRaw('37000000', 8), 0.37);
  assert.equal(fromRaw('1500000', 6), 1.5);
  assert.equal(fromRaw('0', 6), 0);
  assert.equal(fromRaw('42', 0), 42);
});

test('parseAmount reads what people type', () => {
  assert.equal(parseAmount('$1,250.50'), 1250.5);
  assert.equal(parseAmount('.5'), 0.5);
  assert.equal(parseAmount('0'), null);
  assert.equal(parseAmount('1e5'), null);
  assert.equal(parseAmount('abc'), null);
});

test('percent and countdown', () => {
  assert.equal(percent(1.234), '+1.23%');
  assert.equal(percent(-0.3), '−0.30%');
  assert.equal(countdown(61_000), '1:01');
  assert.equal(countdown(-5), '0:00');
});

test('tradePhase never reports a sent trade as filled', () => {
  const later = new Date(Date.now() + 60_000).toISOString();
  const earlier = new Date(Date.now() - 1).toISOString();
  assert.equal(tradePhase('browser_approval_required', later), 'waiting');
  assert.equal(tradePhase('browser_approval_required', earlier), 'expired');
  assert.equal(tradePhase('broadcast', earlier), 'submitting');
  assert.equal(tradePhase('confirmed', earlier), 'confirmed');
  assert.equal(tradePhase('cancelled', later), 'failed');
});

test('qrCells packs two modules per row', () => {
  const rows = qrCells('https://oren.finance/app/trades/review/2b0f3a5e-0000-4000-8000-000000000001');
  assert.ok(rows.length > 10);
  assert.equal(rows.length, Math.ceil(rows[0].length / 2));
});

test('near-zero values read as flat, and tiny share counts stay visible', () => {
  assert.equal(money(-0.001), '$0.00');
  assert.equal(shares(4e-7), '<0.000001 sh');
  assert.equal(printable('ok\u001b]0;pwned\u0007'), 'ok]0;pwned');
});

test('unknown trade statuses are never shown as signed or waiting', () => {
  const later = new Date(Date.now() + 60_000).toISOString();
  assert.equal(tradePhase('something_new', later), 'unknown');
  assert.equal(tradePhase('funding_required', later), 'failed');
  assert.equal(isSigned('signing'), false);
  assert.equal(isSigned('broadcast'), true);
});
