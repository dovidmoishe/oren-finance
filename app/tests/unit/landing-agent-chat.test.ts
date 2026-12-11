import { expect, test } from "vitest";
import * as chat from "@/components/landing/agent-chat-script";
import type { StockInput } from "@/components/landing/agent-chat-script";

const base: StockInput = {
  id: 'nvidia', ticker: 'NVDA', name: 'NVIDIA', price: 148.58, change24h: -1.37,
  closes: [180, 176, 171, 168, 166, 160, 158, 155, 152, 150, 149, 148.58],
  source: 'Tokens.xyz', retrievedAt: '2026-11-27T19:00:00Z',
  analysis: { opportunityScore: 43.9, regime: 'downtrend', momentum7d: 2.76, volatility30d: 7.21 },
};

test('the answer and chips come only from real data, with the score on its scale', () => {
  const stock = chat.chatStock(base);
  expect(stock.answer).toBe("NVIDIA is down 1.37% over 24 hours. On the daily chart it's in a downtrend. Daily-return volatility over 30 days is 7.21%.");
  expect([...stock.chips]).toStrictEqual(['Oren score 44/100', 'Trend: down', '7-day momentum +2.76%']);
  expect(stock.question).toBe("What's happening with NVIDIA?");
});

test('the offer follows the data: a limit at the low in a downtrend, a plain buy otherwise', () => {
  const falling = chat.chatStock({ ...base, price: 160 });
  expect(falling.offer).toMatchObject({ kind: 'limit', price: 148.58 });
  expect(falling.offerText).toMatch(/limit buy at \$148\.58, its lowest close in 12 trading days/);
  // Already trading at its low: no point in a limit below the market.
  expect(chat.chatStock(base).offer.kind).toBe('market');
  expect(chat.chatStock({ ...base, analysis: { ...base.analysis, regime: 'uptrend' } }).offer.kind).toBe('market');
  const preview = chat.orderPreview(falling, 100);
  expect(preview.price).toBe(148.58);
  expect(Math.abs(preview.shares - 100 / 148.58) < 1e-9).toBe(true);
});

test('missing signals are left out, and broken data is not usable', () => {
  const bare = chat.chatStock({ ...base, analysis: undefined });
  expect(bare.answer).toBe('NVIDIA is down 1.37% over 24 hours.');
  expect(bare.chips.length).toBe(0);
  expect(chat.usable(base)).toBe(true);
  expect(chat.usable({ ...base, closes: [1] })).toBe(false);
  expect(chat.usable({ ...base, price: 0 })).toBe(false);
  expect(chat.usable({ ...base, closes: [1, Number.NaN] })).toBe(false);
  const sample = chat.chatStock(chat.SAMPLE_STOCK, true);
  expect(sample.answer).toMatch(/^In this sample, NVIDIA is up/);
  expect(sample.chips[0]).toBe('Sample data');
});

test('the wallet review timeline stops at the draft', () => {
  const stock = chat.chatStock({ ...base, price: 160 });
  const texts = { question: stock.question, answer: stock.answer, offer: stock.offerText };
  const line = chat.chatTimeline(texts);
  const at = (t: number) => chat.chatView(t, line, texts);
  const [askEnd, researchEnd, proposeEnd] = line.chapterEnds;
  expect(at(0).welcome).toBe(true);
  expect(at(askEnd).asked).toBe(true);
  expect(at(askEnd).answerChars, 'research does not start inside the ask chapter').toBe(0);
  expect(at(researchEnd).answerChars, 'the answer finishes inside research').toBe(texts.answer.length);
  expect(at(researchEnd).offerChars).toBe(0);
  expect(at(proposeEnd).draft).toBe(true);
  expect(at(proposeEnd).offerChars).toBe(texts.offer.length);
  // Approval has no timeline: the last chapter ends where the draft waits.
  expect(line.chapterEnds[3]).toBe(proposeEnd);
  // Text is never left half-typed at a chapter boundary.
  for (const end of line.chapterEnds) {
    const view = at(end);
    expect(view.composer === '' || view.composer === texts.question || view.composer === chat.REPLY).toBe(true);
  }
  let previous = at(0);
  for (let t = 0; t <= proposeEnd; t += 40) {
    const view = at(t);
    expect(view.answerChars >= previous.answerChars && view.offerChars >= previous.offerChars).toBe(true);
    previous = view;
  }
});

test('an agent instruction reaches preparation without simulating a second user reply', () => {
  const texts = { question: 'Buy $25 using my grant.', answer: 'Research complete.', offer: 'Checking your grant.', reply: '' };
  const line = chat.chatTimeline(texts);
  expect(line.sendReply).toBe(line.offerEnd);
  for (let t = line.offerEnd; t <= line.draft; t += 50) {
    expect(chat.chatView(t, line, texts).composer).toBe('');
  }
  expect(chat.chatView(line.draft, line, texts).draft).toBe(true);
});

test('progress fills per chapter', () => {
  const line = chat.chatTimeline({ question: 'q?', answer: 'An answer.', offer: 'An offer?' });
  expect([...chat.chapterProgress(0, line)]).toStrictEqual([0, 0, 0, 0]);
  expect([...chat.chapterProgress(line.chapterEnds[1], line)]).toStrictEqual([1, 1, 0, 0]);
});

test('the sparkline fits its box and handles a flat market', () => {
  const path = chat.sparkline([10, 12, 11, 15]);
  const ys = [...path.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
  expect(ys.every((y) => y >= 4 && y <= 60)).toBe(true);
  expect(chat.sparkline([5, 5, 5]).length > 0).toBe(true);
  expect(chat.sparkline([5])).toBe('');
});
