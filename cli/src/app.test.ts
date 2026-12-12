import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from 'tui';
import { createOrenApp } from './app.ts';
import type { AgentEvent, AgentRequest, Oren, PreparedTrade, TradeRequest } from './oren.ts';

const NOW = Date.parse('2026-12-06T15:00:00Z');

function fakeOren(statuses: string[] = ['browser_approval_required']) {
  const prepared: TradeRequest[] = [];
  const asked: AgentRequest[] = [];
  const loaded = { portfolio: 0 };
  const oren: Oren = {
    ask: async (request, onEvent) => {
      asked.push(request);
      const send = (event: AgentEvent) => onEvent(event);
      send({ type: 'turn_started', threadId: 'thread-1' });
      if (/never/.test(request.message)) {
        send({ type: 'tool_started', callId: 'c0', toolName: 'getStockNews' });
        await new Promise((_, reject) => request.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
      }
      if (/both/.test(request.message)) {
        for (const [id, ticker] of [['b1', 'AAPL'], ['b2', 'NVDA']]) {
          send({ type: 'tool_started', callId: id, toolName: 'getSwapQuote' });
          send({
            type: 'tool_completed',
            callId: id,
            toolName: 'getSwapQuote',
            artifact: { type: 'quote', data: { side: 'buy', assetId: ticker.toLowerCase(), ticker, inputAmount: 20, outputAmount: 0.1, estimatedPriceUsd: 200, amountUsd: 20, priceImpactPercent: 0, slippageBps: 300 } },
          });
        }
        if (/slow/.test(request.message)) {
          await new Promise((_, reject) => request.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
        }
        send({ type: 'turn_completed', threadId: 'thread-1', message: { content: 'Two quotes.' } });
        return;
      }
      if (/buy/i.test(request.message)) {
        send({ type: 'tool_started', callId: 'c1', toolName: 'getSwapQuote' });
        send({
          type: 'tool_completed',
          callId: 'c1',
          toolName: 'getSwapQuote',
          artifact: {
            type: 'quote',
            data: { side: 'buy', assetId: 'nvidia', ticker: 'NVDA', inputAmount: 50, outputAmount: 0.3742, estimatedPriceUsd: 133.6, amountUsd: 50, priceImpactPercent: 0.02, slippageBps: 50 },
          },
        });
        send({ type: 'turn_completed', threadId: 'thread-1', message: { content: 'Here is a quote for **$50 of NVDA**.' } });
        return;
      }
      send({ type: 'tool_started', callId: 'c2', toolName: 'getPortfolio' });
      send({ type: 'tool_completed', callId: 'c2', toolName: 'getPortfolio', artifact: { type: 'portfolio', data: { totalValueUsd: 2150, positions: [{}, {}] } } });
      send({ type: 'assistant_delta', delta: 'You hold **NVDA** and AAPL.' });
      send({ type: 'turn_completed', threadId: 'thread-1', message: { content: 'You hold **NVDA** and AAPL.\n\n- NVDA is 62% of it' } });
    },
    portfolio: async () => (loaded.portfolio++, {
      walletAddress: 'wallet',
      totalValueUsd: 2_150,
      absoluteChangeUsd: 21.5,
      percentChange: 1.01,
      cashValueUsd: 500,
      positions: [
        { assetId: 'nvidia', ticker: 'NVDA', name: 'NVIDIA', currentPrice: 133.6, changePercent: -0.3, quantity: 10, valueUsd: 1_336, allocationPercent: 62, availableAmount: 10 },
        { assetId: 'apple', ticker: 'AAPL', name: 'Apple', currentPrice: 210, changePercent: 1.2, quantity: 1.5, valueUsd: 315, allocationPercent: 15, availableAmount: 1.5 },
      ],
    }),
    search: async () => [{ id: 'nvidia', ticker: 'NVDA', name: 'NVIDIA', price: 133.6, priceChange24h: -0.3 }],
    stock: async (id) => ({ id, ticker: 'NVDA', name: 'NVIDIA', price: 133.6, priceChange24h: -0.3, variants: [{ mint: 'mintNVDA', decimals: 8, tradable: true }] }),
    chart: async () => [150, 148, 152, 140, 135, 133.6].map((c, i) => ({ t: NOW - (5 - i) * 86_400_000, c })),
    analysis: async () => ({ opportunityScore: 34.6, signals: { rsi14: 44.4, momentum7d: -8.2, momentum30d: -33.9 }, highlights: ['Below SMA50'], summary: 'NVDA has been in a longer-term downtrend.' }),
    prepareTrade: async (request): Promise<PreparedTrade> => {
      prepared.push(request);
      return {
        intentId: '2b0f3a5e-0000-4000-8000-000000000001',
        side: request.side,
        ticker: 'NVDA',
        stockMint: 'mintNVDA',
        amountUsd: request.amountUsd,
        amountShares: request.amountShares,
        minOutRaw: '37000000',
        slippageBps: 50,
        expiresAt: new Date(NOW + 5 * 60_000).toISOString(),
        approvalUrl: 'https://oren.finance/app/trades/review/2b0f3a5e-0000-4000-8000-000000000001',
      };
    },
    tradeStatus: async (intentId) => ({ intentId, status: statuses.shift() ?? 'confirmed', signature: statuses.length ? undefined : '5sig' }),
  };
  return { oren, prepared, asked, loaded };
}

async function setup(
  statuses?: string[],
  signedIn = true,
  start?: Parameters<typeof createOrenApp>[1],
  loginCompletion?: Promise<void>,
) {
  const { oren, prepared, asked, loaded } = fakeOren(statuses);
  const opened: string[] = [];
  const saved: string[] = [];
  let redraw = () => {};
  const app = createOrenApp({
    oren,
    signedIn,
    login: async (onUrl) => {
      onUrl('https://api.oren.finance/oauth/auth?client_id=test');
      await (loginCompletion ?? new Promise((resolve) => setTimeout(resolve, 5)));
    },
    openUrl: async (url) => (opened.push(url), true),
    stack: {
      read: async () => ({
        repo: 'demo',
        tools: 42,
        stocks: [
          { name: 'Microsoft', ticker: 'MSFT', evidence: ['typescript', 'GitHub Actions'], weight: 3, assetId: 'microsoft', price: 480, priceChange24h: 0.4 },
          { name: 'Meta', ticker: 'META', evidence: ['react'], weight: 2, assetId: 'meta', price: 600, priceChange24h: -1 },
        ],
        others: [{ name: 'Vercel', evidence: ['next'], weight: 1 }],
      }),
      save: async () => (saved.push('card'), '/tmp/demo-in-stocks.png'),
      copyImage: async () => true,
      postUrl: () => 'https://x.com/intent/post?text=demo',
    },
    redraw: () => redraw(),
    quit: () => {},
    now: () => NOW,
  }, start);
  const screen = createTestApp({ view: app.view, keys: app.keys, columns: 110, rows: 30 });
  redraw = () => {
    screen.frame.redraw();
    screen.settle();
  };
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    redraw();
  };
  await flush();
  return { app, screen, flush, prepared, asked, loaded, opened, saved, text: () => screen.screen().join('\n') };
}

test('home lists positions with value and cash', async () => {
  const { text, app } = await setup();
  assert.match(text(), /Total value/);
  assert.match(text(), /\$1,336\.00/);
  assert.match(text(), /NVDA/);
  assert.match(text(), /AAPL/);
  assert.match(text(), /Cash/);
  app.stop();
});

test('signed out home asks to log in', async () => {
  const { text, app } = await setup(undefined, false);
  assert.match(text(), /Press enter to connect/);
  app.stop();
});

test('buy flow prepares a trade and waits for the wallet signature', async () => {
  const { screen, flush, prepared, text, app, opened } = await setup(['browser_approval_required', 'browser_approval_required']);
  screen.press('b');
  await flush();
  assert.match(text(), /Amount in USDC/);
  screen.type('50');
  screen.press('enter');
  await flush();
  assert.deepEqual(prepared, [{ assetId: 'nvidia', side: 'buy', amountUsd: 50 }]);
  assert.match(text(), /Scan to approve on your phone/);
  assert.match(text(), /at least 0\.37 sh/);
  assert.match(text(), /5:00 left/);
  assert.match(text(), /▀/);
  screen.press('o');
  await flush();
  assert.deepEqual(opened, ['https://oren.finance/app/trades/review/2b0f3a5e-0000-4000-8000-000000000001']);
  app.stop();
});

test('sell max uses the shares the wallet can sell', async () => {
  const { screen, flush, prepared, app } = await setup();
  screen.press('s');
  await flush();
  screen.type('max');
  screen.press('enter');
  await flush();
  assert.deepEqual(prepared, [{ assetId: 'nvidia', side: 'sell', amountShares: 10 }]);
  app.stop();
});

test('sell more than held is refused before any quote', async () => {
  const { screen, flush, prepared, text, app } = await setup();
  screen.press('s');
  await flush();
  screen.type('11');
  screen.press('enter');
  await flush();
  assert.equal(prepared.length, 0);
  assert.match(text(), /You can sell up to 10 sh/);
  app.stop();
});

test('a confirmed trade shows the Solana link', async () => {
  const { screen, flush, text, app } = await setup(['confirmed']);
  screen.press('b');
  await flush();
  screen.type('50');
  screen.press('enter');
  await flush();
  assert.match(text(), /Bought NVDA\. Solana confirmed it\./);
  assert.match(text(), /solscan\.io\/tx\/5sig/);
  app.stop();
});

test('stock screen shows the chart and signal score', async () => {
  const { screen, flush, text, app } = await setup();
  screen.press('enter');
  await flush();
  assert.match(text(), / 1D /);
  screen.press('left');
  await flush();
  assert.match(text(), /scrub/);
  assert.match(text(), /Signal score/);
  assert.match(text(), /Below SMA50/);
  app.stop();
});

test('first run: welcome, connect in the browser, land in the portfolio', async () => {
  const login = Promise.withResolvers<void>();
  const { screen, flush, text, app, opened } = await setup(undefined, false, { kind: 'welcome', then: { kind: 'home' } }, login.promise);
  assert.match(text(), /Connect your Oren account/);
  assert.match(text(), /It can never sign/);
  screen.press('enter');
  await flush();
  assert.match(text(), /Finish connecting in your browser/);
  assert.deepEqual(opened, ['https://api.oren.finance/oauth/auth?client_id=test']);
  login.resolve();
  await flush();
  assert.match(text(), /Connected/);
  await new Promise((resolve) => setTimeout(resolve, 950));
  await flush();
  assert.match(text(), /Total value/);
  assert.match(text(), /\$1,336\.00/);
  assert.match(text(), /NVDA/);
  app.stop();
});

test('esc on welcome browses without an account', async () => {
  const { screen, flush, text, app } = await setup(undefined, false, { kind: 'welcome', then: { kind: 'home' } });
  screen.press('escape');
  await flush();
  assert.match(text(), /Press enter to connect/);
  app.stop();
});

test('stack: lists the companies, saves the card and opens a post', async () => {
  const { screen, flush, text, app, opened, saved } = await setup(undefined, false, { kind: 'stack', root: '/repo/demo' });
  assert.match(text(), /demo runs on/);
  assert.match(text(), /MSFT/);
  assert.match(text(), /typescript · GitHub Actions/);
  assert.match(text(), /Also behind your code: Vercel/);
  screen.press('s');
  await flush();
  assert.deepEqual(saved, ['card']);
  assert.match(text(), /Card saved and copied/);
  screen.press('x');
  await flush();
  assert.deepEqual(opened, ['https://x.com/intent/post?text=demo']);
  screen.press('b');
  await flush();
  assert.match(text(), /Connect your Oren account/);
  app.stop();
});

test('ask streams tools and the answer, and follows up in the same thread', async () => {
  const { screen, flush, asked, text, app } = await setup();
  screen.press('a');
  await flush();
  assert.match(text(), /Ask Oren/);
  assert.match(text(), /How did my portfolio do this week\?/);
  screen.type('what do I hold?');
  screen.press('enter');
  await flush();
  assert.match(text(), /› what do I hold\?/);
  assert.match(text(), /⏺ Read your portfolio/);
  assert.match(text(), /⎿  2 holdings · \$2,150\.00/);
  assert.match(text(), /⏺ You hold NVDA and AAPL\./);
  assert.doesNotMatch(text(), /\*\*/);
  screen.type('and apple?');
  screen.press('enter');
  await flush();
  assert.deepEqual(asked.map((request) => [request.message, request.threadId]), [
    ['what do I hold?', undefined],
    ['and apple?', 'thread-1'],
  ]);
  app.stop();
});

test('a quote from the agent goes to the wallet for approval on enter', async () => {
  const { screen, flush, prepared, text, app } = await setup(['browser_approval_required']);
  screen.press('a');
  await flush();
  screen.type('buy $50 of nvda');
  screen.press('enter');
  await flush();
  assert.match(text(), /Quote · Buy NVDA/);
  assert.match(text(), /\$50\.00 → about 0\.37/);
  assert.match(text(), /enter  Send to your Oren wallet to approve/);
  assert.deepEqual(prepared, []);
  screen.press('enter');
  await flush();
  assert.deepEqual(prepared, [{ assetId: 'nvidia', side: 'buy', slippageBps: 50, amountUsd: 50 }]);
  assert.match(text(), /Scan to approve on your phone/);
  screen.press('escape');
  await flush();
  assert.match(text(), /✓ Sent for approval/);
  app.stop();
});

test('a trade from the chat reloads the portfolio once it confirms', async () => {
  const { screen, flush, loaded, text, app } = await setup(['confirmed']);
  assert.equal(loaded.portfolio, 1);
  screen.press('a');
  await flush();
  screen.type('buy $50 of nvda');
  screen.press('enter');
  await flush();
  screen.press('enter');
  await flush();
  assert.match(text(), /Bought NVDA\. Solana confirmed it\./);
  screen.press('escape');
  await flush();
  screen.press('escape');
  await flush();
  assert.match(text(), /Holdings/);
  assert.equal(loaded.portfolio, 2);
  app.stop();
});

test('esc stops a running answer without leaving the chat', async () => {
  const { screen, flush, text, app } = await setup();
  screen.press('a');
  await flush();
  screen.type('this never ends');
  screen.press('enter');
  await flush();
  assert.match(text(), /⏺ Read the news/);
  assert.match(text(), /Working…/);
  screen.press('escape');
  await flush();
  assert.match(text(), /Stopped\. Nothing was traded\./);
  assert.match(text(), /› Ask/);
  app.stop();
});

test('signed out, ask goes through sign-in first', async () => {
  const { screen, flush, text, app } = await setup(undefined, false);
  screen.press('a');
  await flush();
  assert.match(text(), /Your stocks, in the terminal/);
  app.stop();
});

test('a second quote replaces the first, and nothing is sent until the answer ends', async () => {
  const { screen, flush, prepared, text, app } = await setup(['browser_approval_required']);
  screen.press('a');
  await flush();
  screen.type('buy both, slow');
  screen.press('enter');
  await flush();
  assert.match(text(), /Replaced by the quote below/);
  assert.match(text(), /Finishing the answer…/);
  screen.press('enter');
  await flush();
  assert.deepEqual(prepared, []);
  screen.press('escape');
  await flush();
  screen.type('buy both');
  screen.press('enter');
  await flush();
  screen.press('enter');
  await flush();
  // The quote's 3% slippage is capped at Oren's 0.5% for prepared trades.
  assert.deepEqual(prepared, [{ assetId: 'nvda', side: 'buy', slippageBps: 50, amountUsd: 20 }]);
  app.stop();
});

test('oren ask keeps the question through sign-in', async () => {
  const { app, screen, flush, asked, text } = await setup(undefined, false, { kind: 'welcome', then: { kind: 'chat' } });
  app.ask('how is NVDA?');
  screen.press('enter');
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  await flush();
  assert.deepEqual(asked.map((request) => request.message), ['how is NVDA?']);
  assert.match(text(), /› how is NVDA\?/);
  app.stop();
});

test('a status check from a trade you left never lands on the next one', async () => {
  const { oren } = fakeOren();
  let release: (value: { intentId: string; status: string }) => void = () => {};
  const slow = new Promise<{ intentId: string; status: string }>((resolve) => (release = resolve));
  let calls = 0;
  oren.tradeStatus = async (intentId) => (++calls === 1 ? slow : { intentId, status: 'browser_approval_required' });
  let redraw = () => {};
  const app = createOrenApp({
    oren,
    signedIn: true,
    login: async () => {},
    openUrl: async () => true,
    stack: { read: async () => ({ repo: 'x', tools: 0, stocks: [], others: [] }), save: async () => '', copyImage: async () => true, postUrl: () => '' },
    redraw: () => redraw(),
    quit: () => {},
    now: () => NOW,
  });
  const screen = createTestApp({ view: app.view, keys: app.keys, columns: 110, rows: 30 });
  redraw = () => {
    screen.frame.redraw();
    screen.settle();
  };
  const flush = async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
    redraw();
  };
  await flush();
  screen.press('b');
  await flush();
  screen.type('50');
  screen.press('enter');
  await flush();
  screen.press('escape');
  await flush();
  screen.type('60');
  screen.press('enter');
  await flush();
  release({ intentId: '2b0f3a5e-0000-4000-8000-000000000001', status: 'confirmed' });
  await flush();
  const shown = screen.screen().join('\n');
  assert.doesNotMatch(shown, /Solana confirmed it/);
  assert.match(shown, /Sign in your Oren wallet/);
  app.stop();
});

test('a terminal too small to draw says so', async () => {
  const { oren } = fakeOren();
  const app = createOrenApp({
    oren,
    signedIn: true,
    login: async () => {},
    openUrl: async () => true,
    stack: { read: async () => ({ repo: 'x', tools: 0, stocks: [], others: [] }), save: async () => '', copyImage: async () => true, postUrl: () => '' },
    redraw: () => {},
    quit: () => {},
    now: () => NOW,
  });
  const screen = createTestApp({ view: app.view, keys: app.keys, columns: 40, rows: 14 });
  screen.settle();
  assert.match(screen.screen().join('\n'), /at least 64 by 20/);
  app.stop();
});
