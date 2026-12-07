import {
  createMarkdown,
  defaultTheme,
  drawBox,
  drawLines,
  type Frame,
  Input,
  type Key,
  type Line,
  mergeStyles,
  type StyleInput,
  type Styles,
  text,
  truncate,
  widthOf,
  wrap,
} from 'tui';
import { MAX_TRADE_USD } from './config.ts';
import { messageOf, money, percent, shares } from './format.ts';
import { type AgentEvent, type AgentQuote, type Oren, type PreparedTrade, SessionEndedError } from './oren.ts';
import { C, keycaps, S } from './ui.ts';

type Rect = Frame['rect'];

interface ToolRun {
  callId: string;
  name: string;
  state: 'running' | 'done' | 'failed';
  detail?: string;
}

interface QuoteCard {
  quote: AgentQuote;
  /** `replaced`: a later quote in the same answer took its place. */
  state: 'ready' | 'sending' | 'sent' | 'failed' | 'stale' | 'replaced';
  error?: string;
}

interface Turn {
  prompt: string;
  tools: ToolRun[];
  text: string;
  quotes: QuoteCard[];
  error?: string;
  state: 'running' | 'done' | 'stopped' | 'failed';
  started: number;
}

export interface ChatDeps {
  oren: Oren;
  redraw: () => void;
  now: () => number;
  /** The saved sign-in stopped working. */
  onSessionEnded: () => void;
  /** A quote became a prepared trade: show its approval. */
  onTrade: (quote: AgentQuote, trade: PreparedTrade) => void;
  quit: () => void;
}

const SUGGESTIONS = [
  'How did my portfolio do this week?',
  "What's moving NVDA today?",
  'Which of my stocks are most concentrated?',
  'Buy $25 of Apple',
];

/** What each of the agent's tools is doing, in a few words. */
const TOOL_LABELS: Record<string, string> = {
  getPortfolio: 'Read your portfolio',
  getPortfolioActivity: 'Read your activity',
  getTradingCalendar: 'Read your trading calendar',
  getTradingCalendarDay: 'Read a trading day',
  isMarketOpen: 'Check market hours',
  getMarketCalendar: 'Read the market calendar',
  getMarketDayRecap: 'Read the market recap',
  getStock: 'Look up the stock',
  getBitgetMarketContext: 'Read Bitget Reality',
  getStockChart: 'Read the chart',
  getStockNews: 'Read the news',
  analyzeStock: 'Analyze the stock',
  searchStocks: 'Search stocks',
  findOpportunities: 'Scan for opportunities',
  getSignals: 'Read the signals',
  getSwapQuote: 'Get a quote',
  getLimitOrders: 'Read your limit orders',
  getVaults: 'Read your vaults',
  getLeaderboard: 'Read the leaderboard',
  getTraderProfile: 'Read a trader profile',
  getDripOpinions: 'Read writer opinions',
  getDripPicks: "Read writers' picks",
  getCompanyBrief: 'Read the company brief',
  getStockResearch: 'Research the stock',
};

const SPARK = ['·', '✢', '✳', '✶', '✻', '✽', '✻', '✶', '✳', '✢'];

/** Each answer laid out once per width, not on every animation frame. */
const layouts = new WeakMap<object, Map<string, Line[]>>();
function rendered(md: ReturnType<typeof createMarkdown>, source: string, columns: number): Line[] {
  let cache = layouts.get(md);
  if (!cache) layouts.set(md, (cache = new Map()));
  const key = `${columns}:${source}`;
  let lines = cache.get(key);
  if (!lines) {
    lines = md.lines(source, columns);
    if (cache.size > 200) cache.clear();
    cache.set(key, lines);
  }
  return lines;
}

function labelOf(tool: string) {
  return TOOL_LABELS[tool] ?? tool.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

/** One line on what a tool found, from the artifact it returned. */
function describe(artifact: { type: string; data: unknown } | undefined): string | undefined {
  if (!artifact) return undefined;
  const data = artifact.data as Record<string, unknown>;
  switch (artifact.type) {
    case 'portfolio': {
      const positions = Array.isArray(data.positions) ? data.positions.length : 0;
      return `${positions} ${positions === 1 ? 'holding' : 'holdings'} · ${money(Number(data.totalValueUsd))}`;
    }
    case 'stock':
      return `${String(data.ticker)} ${money(Number(data.price))} · ${percent(Number(data.priceChange24h))} today`;
    case 'analysis':
      return `${String(data.ticker)} · signal score ${Math.round(Number(data.opportunityScore))} of 100`;
    case 'quote': {
      const quote = artifact.data as AgentQuote;
      return quote.side === 'buy'
        ? `Buy ${money(quote.amountUsd)} of ${quote.ticker} → about ${shares(quote.outputAmount)}`
        : `Sell ${shares(quote.inputAmount)} of ${quote.ticker} → about ${money(quote.outputAmount)}`;
    }
    case 'opportunities':
      return Array.isArray(artifact.data) ? `${artifact.data.length} ideas` : undefined;
    default:
      return undefined;
  }
}

/** Links the agent writes stay clickable only when they point at Oren. */
function trustedLink(url: string | undefined): string | undefined {
  try {
    const { protocol, hostname } = new URL(url ?? '');
    return protocol === 'https:' && (hostname === 'oren.finance' || hostname.endsWith('.oren.finance')) ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A conversation with Oren's agent, laid out like a coding agent's: your prompt, each tool as it
 * runs, the answer as it streams, and a quote you can send to your wallet to approve.
 */
export function createChat(deps: ChatDeps) {
  const turns: Turn[] = [];
  let threadId: string | undefined;
  let draft = '';
  let suggestion = -1;
  /** Rows scrolled up from the newest. */
  let scroll = 0;
  let page = 10;
  let active: AbortController | undefined;
  let notice = '';
  let markdown: ReturnType<typeof createMarkdown> | undefined;
  let markdownStyles: Styles | undefined;
  /** Bumped by /clear, so work still finishing for the old chat leaves the new one alone. */
  let generation = 0;

  function send(raw: string) {
    const message = raw.trim();
    if (!message) return;
    notice = '';
    if (message === '/clear' || message === '/new') return reset('Started a new chat.');
    if (message === '/exit' || message === '/quit') return deps.quit();
    if (active) {
      notice = 'Oren is still answering. Press esc to stop it first.';
      return deps.redraw();
    }
    for (const turn of turns) for (const quote of turn.quotes) if (quote.state === 'ready' || quote.state === 'failed') quote.state = 'stale';
    const turn: Turn = { prompt: message, tools: [], text: '', quotes: [], state: 'running', started: deps.now() };
    turns.push(turn);
    draft = '';
    suggestion = -1;
    scroll = 0;
    const controller = new AbortController();
    active = controller;
    deps.oren
      .ask({ message, threadId, signal: controller.signal }, (event) => {
        apply(turn, event);
        deps.redraw();
      })
      .then(
        () => {
          if (turn.state === 'running') fail(turn, 'The answer stopped early. Ask again.');
        },
        (error: unknown) => {
          if (controller.signal.aborted) turn.state = 'stopped';
          else {
            fail(turn, messageOf(error));
            if (error instanceof SessionEndedError) deps.onSessionEnded();
          }
        },
      )
      .finally(() => {
        if (active === controller) active = undefined;
        for (const run of turn.tools) if (run.state === 'running') run.state = 'failed';
        deps.redraw();
      });
    deps.redraw();
  }

  function fail(turn: Turn, message: string) {
    turn.state = 'failed';
    turn.error = message;
  }

  function apply(turn: Turn, event: AgentEvent) {
    switch (event.type) {
      case 'turn_started':
        threadId = event.threadId;
        break;
      case 'assistant_delta':
        turn.text += event.delta;
        break;
      case 'assistant_reset':
        // The server resets to the text before the current round, and only text from a round
        // without tool calls is kept, so that is always empty.
        turn.text = '';
        break;
      case 'tool_started':
        turn.tools.push({ callId: event.callId, name: event.toolName, state: 'running' });
        break;
      case 'tool_completed': {
        const run = turn.tools.find((item) => item.callId === event.callId);
        if (run) {
          run.state = 'done';
          run.detail = describe(event.artifact);
        }
        if (event.artifact?.type === 'quote') {
          for (const earlier of turn.quotes) if (earlier.state === 'ready') earlier.state = 'replaced';
          turn.quotes.push({ quote: event.artifact.data as AgentQuote, state: 'ready' });
        }
        break;
      }
      case 'tool_failed': {
        const run = turn.tools.find((item) => item.callId === event.callId);
        if (run) {
          run.state = 'failed';
          run.detail = event.error;
        }
        break;
      }
      case 'turn_completed':
        threadId = event.threadId;
        turn.text = event.message.content;
        turn.state = 'done';
        break;
      case 'turn_failed':
        fail(turn, event.error.message);
        break;
    }
  }

  function reset(message = '') {
    generation += 1;
    active?.abort();
    active = undefined;
    turns.length = 0;
    threadId = undefined;
    draft = '';
    scroll = 0;
    notice = message;
    deps.redraw();
  }

  /** The quote enter sends: the newest one, once the answer that gave it is finished. */
  function pendingQuote(): QuoteCard | undefined {
    const turn = turns.at(-1);
    const quote = turn?.state === 'done' ? turn.quotes.at(-1) : undefined;
    return quote && (quote.state === 'ready' || quote.state === 'failed') ? quote : undefined;
  }

  async function sendQuote(card: QuoteCard) {
    const { quote } = card;
    if (quote.side === 'buy' && !(quote.amountUsd >= 0.01 && quote.amountUsd <= MAX_TRADE_USD)) {
      card.state = 'failed';
      card.error = `Buys run from $0.01 to ${money(MAX_TRADE_USD)}. Ask for a different amount.`;
      return deps.redraw();
    }
    const started = generation;
    card.state = 'sending';
    card.error = undefined;
    deps.redraw();
    try {
      // The trade is quoted again when it's prepared, never looser than the quote shown.
      const trade = await deps.oren.prepareTrade({
        assetId: quote.assetId,
        side: quote.side,
        slippageBps: Math.min(quote.slippageBps, 50),
        ...(quote.side === 'buy' ? { amountUsd: quote.amountUsd } : { amountShares: quote.inputAmount }),
      });
      if (!trade.approvalUrl) throw new Error(trade.message ?? 'Oren did not return a review link.');
      if (started !== generation) return;
      card.state = 'sent';
      deps.onTrade(quote, trade);
    } catch (error) {
      if (started !== generation) return;
      card.state = 'failed';
      card.error = messageOf(error);
      if (error instanceof SessionEndedError) deps.onSessionEnded();
    }
    deps.redraw();
  }

  function submit() {
    const quote = pendingQuote();
    if (!draft.trim() && quote) return void sendQuote(quote);
    send(draft);
  }

  /** Keys the chat takes before the prompt does. False lets them through. */
  function keys(key: Key): boolean {
    if (key.name === 'escape' && active) {
      active.abort();
      notice = 'Stopped.';
    } else if (key.name === 'pageup') scroll += page;
    else if (key.name === 'pagedown') scroll = Math.max(0, scroll - page);
    else if ((key.name === 'up' || key.name === 'down') && !draft && turns.length) {
      scroll = Math.max(0, scroll + (key.name === 'up' ? 2 : -2));
    } else if (key.name === 'tab' && !turns.length) {
      suggestion = (suggestion + 1) % SUGGESTIONS.length;
      draft = SUGGESTIONS[suggestion];
    } else return false;
    deps.redraw();
    return true;
  }

  function stylesFor(frame: Frame) {
    if (!markdown || markdownStyles !== frame.styles) {
      const base = frame.styles;
      markdownStyles = base;
      // Every span on the app's own background, in its text color unless a role says otherwise.
      const branded: Styles = {
        ...base,
        style: (input) => base.style({ ...mergeStyles({ fg: C.text, bg: C.bg }, input), link: trustedLink(input.link) }),
      };
      markdown = createMarkdown(branded, {
        ...defaultTheme,
        primary: { fg: C.accentText },
        heading: { fg: C.bright, bold: true },
        code: { fg: C.accentText },
        link: { fg: C.accentText, underline: true },
        muted: { fg: C.muted },
      });
    }
    return markdown;
  }

  function draw(frame: Frame, body: Rect, foot: number) {
    const md = stylesFor(frame);
    const span = (value: string, style: StyleInput) => ({ text: value, style: frame.styles.style(style) });
    const W = Math.max(20, body.columns);
    const inputY = foot - 4;
    const area = { x: body.x, y: body.y, columns: W, rows: Math.max(1, inputY - body.y - 1) };
    page = Math.max(1, area.rows - 2);
    const lines: Line[] = [];
    const blank = () => lines.push([]);
    const now = deps.now();
    const sparkle = SPARK[Math.floor(now / 120) % SPARK.length];
    const blink = Math.floor(now / 450) % 2 === 0;
    let animate = Boolean(active);

    if (!turns.length) welcome(lines, span, W);

    turns.forEach((turn, index) => {
      if (index > 0 || lines.length) blank();
      // Your prompt, on a raised band like a sent message.
      wrap(turn.prompt, W - 4).forEach((part, i) => {
        lines.push([
          span(i === 0 ? '› ' : '  ', { fg: C.accentText, bg: C.raised, bold: true }),
          span(part.padEnd(Math.max(0, W - 2 - widthOf(part) + part.length)), { fg: C.bright, bg: C.raised }),
        ]);
      });
      blank();
      for (const run of turn.tools) {
        const dot =
          run.state === 'running'
            ? { fg: blink ? C.accent : C.faint, bg: C.bg }
            : run.state === 'failed'
              ? S.down
              : S.up;
        if (run.state === 'running') animate = true;
        lines.push([span('⏺ ', dot), span(truncate(labelOf(run.name), W - 2), S.bold)]);
        if (run.detail) {
          lines.push([
            span('  ⎿  ', S.muted),
            span(truncate(run.detail, W - 5), run.state === 'failed' ? S.down : S.muted),
          ]);
        }
      }
      if (turn.text.trim()) {
        if (turn.tools.length) blank();
        rendered(md, turn.text.trim(), W - 2).forEach((row, i) => {
          lines.push([span(i === 0 ? '⏺ ' : '  ', i === 0 ? S.bold : S.text), ...row]);
        });
      }
      for (const quote of turn.quotes) {
        blank();
        quoteCard(lines, span, quote, Math.min(W, 60), sparkle, turn.state === 'done');
      }
      if (turn.state === 'stopped') lines.push([span('  ⎿  ', S.muted), span('Stopped. Nothing was traded.', S.muted)]);
      if (turn.error) {
        for (const [i, part] of wrap(turn.error, W - 2).entries()) {
          lines.push([span(i === 0 ? '⏺ ' : '  ', S.down), span(part, S.down)]);
        }
      }
      if (turn.state === 'running') {
        blank();
        const verb = turn.text ? 'Writing' : turn.tools.length ? 'Working' : 'Thinking';
        const seconds = Math.max(0, Math.floor((now - turn.started) / 1000));
        lines.push([
          span(`${sparkle} `, S.accent),
          span(`${verb}…`, S.accentBold),
          span(`  ${seconds}s · esc to stop`, S.muted),
        ]);
      }
    });

    const most = Math.max(0, lines.length - area.rows);
    scroll = Math.min(scroll, most);
    drawLines(frame, area, lines, most - scroll);
    if (scroll > 0) {
      const more = `↓ ${scroll} more`;
      text(frame, area.x + W - widthOf(more), area.y + area.rows - 1, more, { fg: C.bg, bg: C.accent });
    }

    // The prompt.
    const busy = Boolean(active);
    const box = drawBox(frame.cells, { x: body.x, y: inputY, columns: W, rows: 3 }, {
      border: 'rounded',
      style: frame.styles.style({ fg: busy ? C.faint : C.accent, bg: C.bg }),
    });
    text(frame, box.x + 1, box.y, '›', busy ? S.muted : S.accentBold);
    const quote = pendingQuote();
    Input.Root(
      frame,
      {
        id: 'ask',
        label: 'Ask Oren',
        value: draft,
        placeholder: busy
          ? 'Oren is answering. Press esc to stop.'
          : quote
            ? 'Press enter to send this quote to your wallet, or ask something else'
            : turns.length
              ? 'Ask a follow-up'
              : 'Ask about your stocks, or say what to buy',
        onValueChange: (value) => {
          draft = value;
          notice = '';
        },
        onSubmit: submit,
      },
      (root) => Input.Field(root, { x: box.x + 3, y: box.y, columns: box.columns - 4, rows: 1 }),
    );

    if (animate) frame.animate();
    const items: [string, string][] = busy
      ? [['esc', 'stop'], ['pgup pgdn', 'scroll']]
      : quote && !draft
        ? [['enter', 'send quote to wallet'], ['esc', 'back'], ['/clear', 'new chat']]
        : !turns.length
          ? [['enter', 'send'], ['tab', 'try an example'], ['esc', 'back']]
          : [['enter', 'send'], ['↑↓', 'scroll'], ['/clear', 'new chat'], ['esc', 'back']];
    keycaps(frame, foot, items, notice);
  }

  return {
    draw,
    keys,
    send,
    busy: () => Boolean(active),
    /** Puts text in the prompt without sending it. */
    prefill: (value: string) => {
      if (!active) draft = value;
    },
    stop: () => active?.abort(),
  };
}

type SpanOf = (value: string, style: StyleInput) => { text: string; style: number };

function welcome(lines: Line[], span: SpanOf, W: number) {
  const width = Math.min(W, 64);
  const inner = width - 4;
  const border = { fg: C.line, bg: C.bg };
  const row = (parts: { text: string; style: number }[], used: number) =>
    lines.push([span('│ ', border), ...parts, span(' '.repeat(Math.max(0, inner - used)), S.text), span(' │', border)]);
  lines.push([span(`╭${'─'.repeat(width - 2)}╮`, border)]);
  row([span('✻ ', S.accent), span('Ask Oren', S.bold)], 10);
  row([], 0);
  const intro =
    'Ask about your stocks or the market, or say what to buy. Oren reads your portfolio and research. A trade waits for you to approve it in your Oren wallet.';
  for (const part of wrap(intro, inner - 2)) row([span(`  ${part}`, S.text)], widthOf(part) + 2);
  row([], 0);
  row([span('  Try', S.muted)], 5);
  for (const example of SUGGESTIONS) {
    const value = truncate(example, inner - 6);
    row([span('  › ', S.accent), span(value, S.muted)], widthOf(value) + 4);
  }
  lines.push([span(`╰${'─'.repeat(width - 2)}╯`, border)]);
}

function quoteCard(lines: Line[], span: SpanOf, card: QuoteCard, width: number, sparkle: string, finished: boolean) {
  const { quote, state } = card;
  const inner = width - 4;
  const live = state === 'ready' || state === 'sending';
  const border = { fg: live ? C.accent : C.line, bg: C.bg };
  const row = (parts: { text: string; style: number }[], used: number) =>
    lines.push([span('│ ', border), ...parts, span(' '.repeat(Math.max(0, inner - used)), S.text), span(' │', border)]);
  const title = ` Quote · ${quote.side === 'buy' ? 'Buy' : 'Sell'} ${quote.ticker} `;
  lines.push([span('╭─', border), span(title, live ? S.accentBold : S.muted), span(`${'─'.repeat(Math.max(0, width - 3 - widthOf(title)))}╮`, border)]);
  const headline =
    quote.side === 'buy'
      ? `${money(quote.amountUsd)} → about ${shares(quote.outputAmount)}`
      : `${shares(quote.inputAmount)} → about ${money(quote.outputAmount)}`;
  row([span(truncate(headline, inner), S.bold)], Math.min(inner, widthOf(headline)));
  const terms = `at ${money(quote.estimatedPriceUsd)} · price impact ${quote.priceImpactPercent.toFixed(2)}% · slippage limit ${(quote.slippageBps / 100).toFixed(2)}%`;
  for (const part of wrap(terms, inner)) row([span(part, S.muted)], widthOf(part));
  if (quote.marketSession && !quote.marketSession.regular) {
    for (const part of wrap(quote.marketSession.summary, inner)) row([span(part, S.warn)], widthOf(part));
  }
  row([], 0);
  const action: [string, StyleInput] =
    state === 'ready' && !finished
      ? ['Finishing the answer…', S.muted]
      : state === 'ready'
      ? ['enter  Send to your Oren wallet to approve', S.accentBold]
      : state === 'sending'
        ? [`${sparkle} Preparing your trade…`, S.accentBold]
        : state === 'sent'
          ? ['✓ Sent for approval in your Oren wallet', S.up]
          : state === 'stale'
            ? ['Older quote. Ask again for a fresh one.', S.muted]
            : state === 'replaced'
              ? ['Replaced by the quote below.', S.muted]
            : [card.error ?? 'Could not prepare this trade.', S.down];
  for (const part of wrap(action[0], inner)) row([span(part, action[1])], widthOf(part));
  if (state === 'failed') row([span('Press enter to try again.', S.muted)], 25);
  lines.push([span(`╰${'─'.repeat(width - 2)}╯`, border)]);
}
