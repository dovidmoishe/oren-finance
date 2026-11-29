import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../components/landing/agent-chat-script.ts', import.meta.url), 'utf8');
const chat = {};
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: chat });

const base = {
  id: 'nvidia', ticker: 'NVDA', name: 'NVIDIA', price: 148.58, change24h: -1.37,
  closes: [180, 176, 171, 168, 166, 160, 158, 155, 152, 150, 149, 148.58],
  source: 'Tokens.xyz', retrievedAt: '2026-11-27T19:00:00Z',
  analysis: { opportunityScore: 43.9, regime: 'downtrend', momentum7d: 2.76, volatility30d: 7.21 },
};

test('the answer and chips come only from real data, with the score on its scale', () => {
  const stock = chat.chatStock(base);
  assert.equal(stock.answer, "NVIDIA is down 1.37% over 24 hours. On the daily chart it's in a downtrend. Daily-return volatility over 30 days is 7.21%.");
  assert.deepEqual([...stock.chips], ['Oren score 44/100', 'Trend: down', '7-day momentum +2.76%']);
  assert.equal(stock.question, "What's happening with NVIDIA?");
});

test('the offer follows the data: a limit at the low in a downtrend, a plain buy otherwise', () => {
  const falling = chat.chatStock({ ...base, price: 160 });
  assert.equal(falling.offer.kind, 'limit');
  assert.equal(falling.offer.price, 148.58);
  assert.match(falling.offerText, /limit buy at \$148\.58, its lowest close in 12 trading days/);
  // Already trading at its low: no point in a limit below the market.
  assert.equal(chat.chatStock(base).offer.kind, 'market');
  assert.equal(chat.chatStock({ ...base, analysis: { ...base.analysis, regime: 'uptrend' } }).offer.kind, 'market');
  const preview = chat.orderPreview(falling, 100);
  assert.equal(preview.price, 148.58);
  assert.ok(Math.abs(preview.shares - 100 / 148.58) < 1e-9);
});

test('missing signals are left out, and broken data is not usable', () => {
  const bare = chat.chatStock({ ...base, analysis: undefined });
  assert.equal(bare.answer, 'NVIDIA is down 1.37% over 24 hours.');
  assert.equal(bare.chips.length, 0);
  assert.equal(chat.usable(base), true);
  assert.equal(chat.usable({ ...base, closes: [1] }), false);
  assert.equal(chat.usable({ ...base, price: 0 }), false);
  assert.equal(chat.usable({ ...base, closes: [1, Number.NaN] }), false);
  const sample = chat.chatStock(chat.SAMPLE_STOCK, true);
  assert.match(sample.answer, /^In this sample, NVIDIA is up/);
  assert.equal(sample.chips[0], 'Sample data');
});

test('the wallet review timeline stops at the draft', () => {
  const stock = chat.chatStock({ ...base, price: 160 });
  const texts = { question: stock.question, answer: stock.answer, offer: stock.offerText };
  const line = chat.chatTimeline(texts);
  const at = (t) => chat.chatView(t, line, texts);
  const [askEnd, researchEnd, proposeEnd] = line.chapterEnds;
  assert.equal(at(0).welcome, true);
  assert.equal(at(askEnd).asked, true);
  assert.equal(at(askEnd).answerChars, 0, 'research does not start inside the ask chapter');
  assert.equal(at(researchEnd).answerChars, texts.answer.length, 'the answer finishes inside research');
  assert.equal(at(researchEnd).offerChars, 0);
  assert.equal(at(proposeEnd).draft, true);
  assert.equal(at(proposeEnd).offerChars, texts.offer.length);
  // Approval has no timeline: the last chapter ends where the draft waits.
  assert.equal(line.chapterEnds[3], proposeEnd);
  // Text is never left half-typed at a chapter boundary.
  for (const end of line.chapterEnds) {
    const view = at(end);
    assert.ok(view.composer === '' || view.composer === texts.question || view.composer === chat.REPLY);
  }
  let previous = at(0);
  for (let t = 0; t <= proposeEnd; t += 40) {
    const view = at(t);
    assert.ok(view.answerChars >= previous.answerChars && view.offerChars >= previous.offerChars);
    previous = view;
  }
});

test('an agent instruction reaches preparation without simulating a second user reply', () => {
  const texts = { question: 'Buy $25 using my grant.', answer: 'Research complete.', offer: 'Checking your grant.', reply: '' };
  const line = chat.chatTimeline(texts);
  assert.equal(line.sendReply, line.offerEnd);
  for (let t = line.offerEnd; t <= line.draft; t += 50) {
    assert.equal(chat.chatView(t, line, texts).composer, '');
  }
  assert.equal(chat.chatView(line.draft, line, texts).draft, true);
});

test('progress fills per chapter', () => {
  const line = chat.chatTimeline({ question: 'q?', answer: 'An answer.', offer: 'An offer?' });
  assert.deepEqual([...chat.chapterProgress(0, line)], [0, 0, 0, 0]);
  assert.deepEqual([...chat.chapterProgress(line.chapterEnds[1], line)], [1, 1, 0, 0]);
});

test('the sparkline fits its box and handles a flat market', () => {
  const path = chat.sparkline([10, 12, 11, 15]);
  const ys = [...path.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.ok(ys.every((y) => y >= 4 && y <= 60));
  assert.ok(chat.sparkline([5, 5, 5]).length > 0);
  assert.equal(chat.sparkline([5]), '');
});
