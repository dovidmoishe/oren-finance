import { drawBox, type Frame, Input, type Key, matchesShortcut, type StyleInput, split, text, truncate, widthOf, wrap } from 'tui';
import { MAX_TRADE_USD } from './config.ts';
import { countdown, fromRaw, messageOf, money, parseAmount, percent, shares } from './format.ts';
import {
  type Analysis,
  type ChartRange,
  type Oren,
  type Point,
  type Portfolio,
  type PreparedTrade,
  SessionEndedError,
  type StockDetail,
  type StockHit,
  type TradeStatus,
} from './oren.ts';
import { createChat } from './chat.ts';
import { qrCells } from './qr.ts';
import { isFinal, isSigned, tradePhase } from './trade-status.ts';
import { drawWelcome, type SignIn } from './welcome.ts';
import type { Stack } from './stack/stack.ts';
import {
  areaChart,
  bar,
  bigText,
  bigWidth,
  C,
  changeKind,
  dateLabel,
  fill,
  keycaps,
  on,
  panel,
  pill,
  resample,
  rowHighlight,
  S,
  spark,
  stackedBar,
  tone,
} from './ui.ts';

type Screen =
  | { kind: 'welcome'; then: Screen }
  | { kind: 'home' }
  | { kind: 'chat' }
  | { kind: 'stack'; root: string }
  | { kind: 'search' }
  | { kind: 'stock'; assetId: string }
  | { kind: 'ticket'; assetId: string; side: 'buy' | 'sell' }
  | { kind: 'approve'; assetId: string; trade: PreparedTrade };

type Load<T> = { state: 'loading' } | { state: 'ready'; value: T } | { state: 'error'; message: string };

const RANGES: ChartRange[] = ['1D', '1W', '1M', '1Y'];
const RANGE_WORDS: Record<ChartRange, string> = { '1D': 'the day', '1W': 'the week', '1M': 'the month', '1Y': 'the year' };
/** Smaller than this, the screens overlap: say so instead of drawing them broken. */
const MIN_COLUMNS = 64;
const MIN_ROWS = 20;
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export interface AppDeps {
  oren: Oren;
  signedIn: boolean;
  /** Signs in through the browser; `onUrl` gets the consent page to open. */
  login: (onUrl: (url: string) => void, signal: AbortSignal) => Promise<void>;
  openUrl: (url: string) => Promise<boolean>;
  /** Reads what a repo is built on; the card helpers save and share it. */
  stack: {
    read: (root: string) => Promise<Stack>;
    save: (stack: Stack) => Promise<string>;
    copyImage: (path: string) => Promise<boolean>;
    postUrl: (stack: Stack) => string;
  };
  /** Asks for a frame to be drawn: set once the app runs. */
  redraw: () => void;
  quit: () => void;
  now?: () => number;
}

export function createOrenApp(deps: AppDeps, start: Screen = { kind: 'home' }) {
  const now = deps.now ?? Date.now;
  const loads = new Map<string, Load<unknown>>();
  const history: Screen[] = [];
  let screen: Screen = start;
  let selected = 0;
  let query = '';
  let searched = '';
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let range: ChartRange = '1M';
  /** Where the chart's scrub cursor sits, 0 to 1; undefined when it's off. */
  let cursor: number | undefined;
  let amount = '';
  let ticketError = '';
  let preparing = false;
  let status: TradeStatus | undefined;
  let notice = '';
  let poller: ReturnType<typeof setTimeout> | undefined;
  /** Bumped whenever polling stops, so a check still in flight can't land on another trade. */
  let pollRun = 0;
  let signedIn = deps.signedIn;
  let signIn: SignIn = { state: 'idle' };
  let cancelSignIn: AbortController | undefined;
  /** A question from `oren ask "…"`, kept until there's an account to ask with. */
  let pendingQuestion = '';
  const chat = createChat({
    oren: deps.oren,
    redraw: () => deps.redraw(),
    now,
    onSessionEnded: () => endSession(),
    onTrade: (quote, trade) => openApproval(quote.assetId, trade),
    quit: () => deps.quit(),
  });

  function load<T>(key: string, work: () => Promise<T>): Load<T> {
    const existing = loads.get(key) as Load<T> | undefined;
    if (existing) return existing;
    loads.set(key, { state: 'loading' });
    work().then(
      (value) => loads.set(key, { state: 'ready', value }),
      (error: unknown) => {
        loads.set(key, { state: 'error', message: messageOf(error) });
        if (error instanceof SessionEndedError) endSession();
      },
    ).finally(deps.redraw);
    return { state: 'loading' };
  }

  const portfolio = () =>
    signedIn ? load<Portfolio>('portfolio', () => deps.oren.portfolio()) : undefined;
  const stock = (id: string) => load<StockDetail>(`stock:${id}`, () => deps.oren.stock(id));
  const series = (id: string, r: ChartRange) => load<Point[]>(`chart:${id}:${r}`, () => deps.oren.chart(id, r));
  const analysis = (id: string) => load<Analysis | null>(`analysis:${id}`, () => deps.oren.analysis(id));
  const stackOf = (root: string) => load<Stack>(`stack:${root}`, () => deps.stack.read(root));
  let savedCard = '';
  const results = () =>
    searched ? load<StockHit[]>(`search:${searched}`, () => deps.oren.search(searched)) : undefined;

  /** Where to send someone who needs an account first: the welcome screen, then `then`. */
  function needAccount(then: Screen) {
    return signedIn ? then : ({ kind: 'welcome', then } as const);
  }

  function endSession() {
    if (!signedIn) return;
    signedIn = false;
    loads.delete('portfolio');
    signIn = { state: 'idle', reason: 'Your Oren session ended. Connect again to pick up where you left off.' };
    history.length = 0;
    show({ kind: 'welcome', then: { kind: 'home' } });
  }

  function startSignIn(then: Screen) {
    if (signIn.state === 'opening' || signIn.state === 'waiting' || signIn.state === 'done') return;
    signIn = { state: 'opening' };
    cancelSignIn = new AbortController();
    const { signal } = cancelSignIn;
    deps
      .login((url) => {
        signIn = { state: 'waiting', url };
        void deps.openUrl(url);
        deps.redraw();
      }, signal)
      .then(
        () => {
          signedIn = true;
          signIn = { state: 'done' };
          loads.delete('portfolio');
          portfolio();
          setTimeout(() => {
            history.length = 0;
            signIn = { state: 'idle' };
            show(then);
            notice = 'Connected to Oren.';
          }, 900);
        },
        (error: unknown) => {
          signIn = signal.aborted ? { state: 'idle' } : { state: 'error', message: messageOf(error) };
        },
      )
      .finally(deps.redraw);
    deps.redraw();
  }

  function openApproval(assetId: string, trade: PreparedTrade) {
    loads.delete('portfolio');
    go({ kind: 'approve', assetId, trade });
  }

  function go(next: Screen) {
    history.push(screen);
    show(next);
  }

  function back() {
    show(history.pop() ?? { kind: 'home' });
  }

  function show(next: Screen) {
    stopPolling();
    screen = next;
    selected = 0;
    cursor = undefined;
    ticketError = '';
    notice = '';
    if (next.kind === 'ticket') amount = '';
    if (next.kind === 'approve') startPolling(next.trade);
    if (next.kind === 'chat' && signedIn && pendingQuestion) {
      chat.send(pendingQuestion);
      pendingQuestion = '';
    }
    deps.redraw();
  }

  /** Checks the trade every 2 seconds, one check at a time, until it's final or left. */
  function startPolling(trade: PreparedTrade) {
    status = undefined;
    const run = ++pollRun;
    const tick = async () => {
      try {
        const next = await deps.oren.tradeStatus(trade.intentId);
        if (run !== pollRun) return;
        if (next.intentId === trade.intentId) status = next;
      } catch (error) {
        if (run !== pollRun) return;
        notice = `Couldn't check the trade: ${messageOf(error)}`;
      }
      const phase = tradePhase(status?.status ?? 'prepared', trade.expiresAt, now());
      // Holdings changed: the next portfolio view and sell ticket read them fresh.
      if (phase === 'confirmed') loads.delete('portfolio');
      if (!isFinal(phase)) poller = setTimeout(() => void tick(), 2_000);
      deps.redraw();
    };
    void tick();
  }

  function stopPolling() {
    pollRun += 1;
    if (poller) clearTimeout(poller);
    poller = undefined;
    status = undefined;
  }

  function holding(assetId: string) {
    const p = portfolio();
    return p?.state === 'ready' ? p.value.positions.find((position) => position.assetId === assetId) : undefined;
  }

  async function submitTicket(target: Extract<Screen, { kind: 'ticket' }>) {
    if (preparing) return;
    const held = holding(target.assetId);
    const value =
      target.side === 'sell' && amount.trim().toLowerCase() === 'max' ? held?.availableAmount ?? null : parseAmount(amount);
    if (value === null) {
      ticketError = target.side === 'buy' ? 'Enter a dollar amount, like 50.' : 'Enter a number of shares, or max.';
    } else if (target.side === 'buy' && (value < 0.01 || value > MAX_TRADE_USD)) {
      ticketError = `Buys run from $0.01 to ${money(MAX_TRADE_USD)}.`;
    } else if (target.side === 'sell' && held && value > held.availableAmount + 1e-9) {
      ticketError = `You can sell up to ${shares(held.availableAmount)}.`;
    } else {
      ticketError = '';
      preparing = true;
      deps.redraw();
      try {
        const trade = await deps.oren.prepareTrade({
          assetId: target.assetId,
          side: target.side,
          ...(target.side === 'buy' ? { amountUsd: value } : { amountShares: value }),
        });
        if (!trade.approvalUrl) throw new Error(trade.message ?? 'Oren did not return a review link.');
        openApproval(target.assetId, trade);
      } catch (error) {
        ticketError = messageOf(error);
      } finally {
        preparing = false;
      }
    }
    deps.redraw();
  }

  function keys(key: Key, frame: Frame): boolean {
    if (screen.kind === 'welcome') return welcomeKeys(key, frame, screen.then);
    if (screen.kind === 'chat' && chat.keys(key)) return true;
    if (matchesShortcut(key, 'escape')) {
      if (cursor !== undefined) {
        cursor = undefined;
        deps.redraw();
        return true;
      }
      if (screen.kind === 'home') return false;
      back();
      return true;
    }
    const char = key.name === 'char' && !key.ctrl && !key.alt ? key.text : '';
    switch (screen.kind) {
      case 'home': {
        if (!signedIn && key.name === 'enter') {
          go({ kind: 'welcome', then: { kind: 'home' } });
          return true;
        }
        const rows = portfolio()?.state === 'ready' ? (portfolio() as { value: Portfolio }).value.positions : [];
        if (char === 'q') deps.quit();
        else if (char === '/') go({ kind: 'search' });
        else if (char === 'a') go(needAccount({ kind: 'chat' }));
        else if (char === 't') go({ kind: 'stack', root: process.cwd() });
        else if (char === 'r') {
          for (const k of [...loads.keys()]) if (k === 'portfolio' || k.startsWith('chart:')) loads.delete(k);
        } else if ((key.name === 'down' || char === 'j') && rows.length) selected = (selected + 1) % rows.length;
        else if ((key.name === 'up' || char === 'k') && rows.length) selected = (selected - 1 + rows.length) % rows.length;
        else if (key.name === 'enter' && rows[selected]) go({ kind: 'stock', assetId: rows[selected].assetId });
        else if ((char === 'b' || char === 's') && rows[selected])
          go({ kind: 'ticket', assetId: rows[selected].assetId, side: char === 'b' ? 'buy' : 'sell' });
        else return false;
        deps.redraw();
        return true;
      }
      case 'stack': {
        const s = stackOf(screen.root);
        const rows = s.state === 'ready' ? s.value.stocks : [];
        const row = rows[selected];
        if ((key.name === 'down' || char === 'j') && rows.length) selected = (selected + 1) % rows.length;
        else if ((key.name === 'up' || char === 'k') && rows.length) selected = (selected - 1 + rows.length) % rows.length;
        else if (key.name === 'enter' && row?.assetId) go({ kind: 'stock', assetId: row.assetId });
        else if (char === 'b' && row?.assetId) go(needAccount({ kind: 'ticket', assetId: row.assetId, side: 'buy' }));
        else if (char === 's' && s.state === 'ready' && rows.length) void saveStackCard(s.value);
        else if (char === 'x' && s.state === 'ready' && rows.length) void postStack(s.value);
        else if (char === 'q') deps.quit();
        else return false;
        deps.redraw();
        return true;
      }
      case 'search': {
        const hits = results();
        const list = hits?.state === 'ready' ? hits.value : [];
        if (key.name === 'down' && list.length) selected = (selected + 1) % list.length;
        else if (key.name === 'up' && list.length) selected = (selected - 1 + list.length) % list.length;
        else return false;
        deps.redraw();
        return true;
      }
      case 'stock': {
        const index = ['1', '2', '3', '4'].indexOf(char);
        const step = key.shift ? 0.1 : 0.02;
        if (index >= 0) range = RANGES[index];
        else if (key.name === 'left' || char === 'h') cursor = Math.max(0, (cursor ?? 1) - step);
        else if (key.name === 'right' || char === 'l') cursor = Math.min(1, (cursor ?? 1 - step) + step);
        else if (char === 'b' || char === 's') {
          go(needAccount({ kind: 'ticket', assetId: screen.assetId, side: char === 'b' ? 'buy' : 'sell' }));
        } else if (char === 'a') {
          chat.prefill(`What's going on with ${tickerOf(screen.assetId)}?`);
          go(needAccount({ kind: 'chat' }));
        } else if (char === 'q') deps.quit();
        else return false;
        deps.redraw();
        return true;
      }
      case 'chat':
        return false;
      case 'ticket': {
        if (key.name === 'tab') {
          screen = { ...screen, side: screen.side === 'buy' ? 'sell' : 'buy' };
          amount = '';
          ticketError = '';
          deps.redraw();
          return true;
        }
        return false;
      }
      case 'approve': {
        const phase = tradePhase(status?.status ?? 'prepared', screen.trade.expiresAt, now());
        const url = screen.trade.approvalUrl!;
        if (char === 'o') {
          void deps.openUrl(url).then((ok) => {
            notice = ok ? 'Opened the review in your browser.' : 'No browser here. Scan the code instead.';
            deps.redraw();
          });
        } else if (char === 'c') {
          frame.copy(url);
          notice = 'Copied the review link.';
        } else if (key.name === 'enter' && isFinal(phase)) {
          history.length = 0;
          show({ kind: 'home' });
        } else return false;
        deps.redraw();
        return true;
      }
    }
  }

  async function saveStackCard(stack: Stack) {
    notice = 'Drawing your card…';
    deps.redraw();
    try {
      savedCard = await deps.stack.save(stack);
      const copied = await deps.stack.copyImage(savedCard);
      notice = copied ? 'Card saved and copied. Press x to post it.' : 'Card saved. Press x to post it.';
    } catch (error) {
      notice = `Couldn't draw the card: ${messageOf(error)}`;
    }
    deps.redraw();
  }

  async function postStack(stack: Stack) {
    if (!savedCard) await saveStackCard(stack);
    const opened = await deps.openUrl(deps.stack.postUrl(stack));
    notice = opened ? 'Paste the card into your post.' : 'No browser here. The card is saved.';
    deps.redraw();
  }

  function welcomeKeys(key: Key, frame: Frame, then: Screen): boolean {
    const char = key.name === 'char' && !key.ctrl && !key.alt ? key.text : '';
    if (key.name === 'enter' && (signIn.state === 'idle' || signIn.state === 'error')) startSignIn(then);
    else if (matchesShortcut(key, 'escape')) {
      if (signIn.state === 'opening' || signIn.state === 'waiting') {
        cancelSignIn?.abort();
        signIn = { state: 'idle' };
      } else if (signIn.state !== 'done') {
        signIn = { state: 'idle' };
        if (history.length) back();
        else show({ kind: 'home' });
      }
    } else if (char === 'o' && signIn.state === 'waiting') void deps.openUrl(signIn.url);
    else if (char === 'c' && signIn.state === 'waiting') frame.copy(signIn.url);
    else if (char === 't' && (signIn.state === 'idle' || signIn.state === 'error')) go({ kind: 'stack', root: process.cwd() });
    else if (char === 'q') {
      cancelSignIn?.abort();
      deps.quit();
    }
    else return false;
    deps.redraw();
    return true;
  }

  function view(frame: Frame) {
    fill(frame);
    const { columns, rows } = frame.rect;
    if (columns < MIN_COLUMNS || rows < MIN_ROWS) {
      const lines = wrap(`Make this window at least ${MIN_COLUMNS} by ${MIN_ROWS} to use Oren. It's ${columns} by ${rows}.`, Math.max(1, columns - 2));
      lines.forEach((line, i) => text(frame, 1, Math.floor(rows / 2) - 1 + i, line, i ? S.muted : S.bold));
      return;
    }
    if (screen.kind === 'welcome') return drawWelcome(frame, signIn, spin());
    const body = { x: 2, y: 2, columns: Math.max(0, columns - 4), rows: Math.max(0, rows - 4) };
    const foot = rows - 1;
    switch (screen.kind) {
      case 'home':
        header(frame, ['Portfolio']);
        return drawHome(frame, body, foot);
      case 'chat':
        header(frame, ['Ask']);
        return chat.draw(frame, body, foot);
      case 'search':
        header(frame, ['Search']);
        return drawSearch(frame, body, foot);
      case 'stack':
        header(frame, ['Your stack']);
        return drawStack(frame, body, foot, screen.root);
      case 'stock':
        header(frame, [tickerOf(screen.assetId)]);
        return drawStock(frame, body, foot, screen.assetId);
      case 'ticket':
        header(frame, [tickerOf(screen.assetId), screen.side === 'buy' ? 'Buy' : 'Sell']);
        return drawTicket(frame, body, foot, screen);
      case 'approve':
        header(frame, [screen.trade.ticker, 'Approve']);
        return drawApprove(frame, body, foot, screen);
    }
  }

  function tickerOf(assetId: string) {
    const s = loads.get(`stock:${assetId}`) as Load<StockDetail> | undefined;
    return s?.state === 'ready' ? s.value.ticker : '…';
  }

  function header(frame: Frame, crumbs: string[]) {
    let x = text(frame, 2, 0, '◆', S.accent);
    x = text(frame, x + 1, 0, 'oren', S.bold);
    crumbs.forEach((crumb, i) => {
      x = text(frame, x + 1, 0, '›', S.faint);
      x = text(frame, x + 1, 0, crumb, i === crumbs.length - 1 ? S.text : S.muted);
    });
    const clock = new Date(now()).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const status = signedIn ? 'Connected' : 'Guest';
    const right = frame.rect.columns - 2 - widthOf(clock);
    text(frame, right, 0, clock, S.muted);
    const statusX = right - widthOf(status) - 5;
    text(frame, statusX, 0, signedIn ? '●' : '○', signedIn ? S.up : S.faint);
    text(frame, statusX + 2, 0, status, S.muted);
  }

  /**
   * What today's holdings would have been worth over the past week: each stock's closes, read at
   * the same moments, times the shares held now, plus cash. Not the account's own history.
   */
  function holdingsSeries(p: Portfolio): Point[] | undefined {
    const parts = p.positions.map((position) => ({ position, s: series(position.assetId, '1W') }));
    const ready = parts.flatMap((part) =>
      part.s.state === 'ready' && part.s.value.length > 1 ? [{ position: part.position, points: part.s.value }] : [],
    );
    if (!ready.length || ready.length < parts.length) return undefined;
    const start = Math.max(...ready.map((part) => part.points[0].t));
    const end = Math.min(...ready.map((part) => part.points.at(-1)!.t));
    if (!(end > start)) return undefined;
    const count = 80;
    return Array.from({ length: count }, (_, i) => {
      const t = start + ((end - start) * i) / (count - 1);
      const value = ready.reduce((sum, part) => sum + priceAt(part.points, t) * part.position.quantity, p.cashValueUsd ?? 0);
      return { t, c: value };
    });
  }

  function drawHome(frame: Frame, body: Frame['rect'], foot: number) {
    const p = portfolio();
    if (!p) {
      const box = panel(frame, { ...body, rows: Math.min(body.rows, 9) }, 'Portfolio');
      text(frame, box.x, box.y + 1, 'Connect your Oren account to see your stocks here.', S.bold);
      text(frame, box.x, box.y + 3, 'Press enter to connect, or / to look up any stock.', S.muted);
      text(frame, box.x, box.y + 4, 'Press t to see the public companies this codebase runs on.', S.muted);
      return keycaps(frame, foot, [['enter', 'connect'], ['a', 'ask oren'], ['t', 'your stack'], ['/', 'search'], ['q', 'quit']], notice);
    }
    if (p.state !== 'ready') {
      loadingOrError(frame, body, p, 'Loading your stocks');
      return keycaps(frame, foot, [['/', 'search'], ['q', 'quit']], notice);
    }
    const { totalValueUsd, percentChange, absoluteChangeUsd, positions, cashValueUsd } = p.value;
    const heroRows = body.rows >= 24 ? 9 : 7;
    const hero = panel(frame, { ...body, rows: heroRows }, 'Portfolio');
    const total = money(totalValueUsd);
    const big = bigWidth(total) <= hero.columns / 2 && hero.rows >= 6;
    text(frame, hero.x, hero.y, 'Total value', S.muted);
    if (big) bigText(frame, hero.x, hero.y + 1, total);
    else text(frame, hero.x, hero.y + 1, total, S.bold);
    const changeY = hero.y + (big ? 5 : 3);
    const x = pill(
      frame,
      hero.x,
      changeY,
      `${absoluteChangeUsd >= 0 ? '+' : '−'}${money(Math.abs(absoluteChangeUsd))}  ${percent(percentChange)}`,
      changeKind(percentChange),
    );
    text(frame, x + 1, changeY, 'today', S.muted);
    const chartX = hero.x + Math.max(bigWidth(total), 30) + 6;
    const chartArea = { x: chartX, y: hero.y + 1, columns: hero.x + hero.columns - chartX, rows: hero.rows - 1 };
    const trend = holdingsSeries(p.value);
    if (chartArea.columns >= 20) {
      text(frame, chartArea.x, hero.y, "Today's holdings at the past week's prices", S.faint);
      if (trend) areaChart(frame, chartArea, trend, { axes: false });
    }

    const list = panel(frame, { x: body.x, y: body.y + heroRows, columns: body.columns, rows: body.rows - heroRows }, 'Holdings');
    if (!positions.length) {
      text(frame, list.x, list.y + 1, 'No stocks yet. Press / to find one to buy.', S.muted);
    }
    const W = list.columns;
    const cols = {
      today: W - 10,
      value: W - 23,
      shares: W - 36,
      alloc: W >= 84 ? W - 54 : -1,
      spark: W >= 100 ? W - 70 : -1,
    };
    const nameEnd = (cols.spark > 0 ? cols.spark : cols.alloc > 0 ? cols.alloc : cols.shares) - 2;
    const at = (col: number) => list.x + col;
    text(frame, list.x + 1, list.y, 'Stock', S.faint);
    if (cols.spark > 0) text(frame, at(cols.spark), list.y, '7 days', S.faint);
    if (cols.alloc > 0) text(frame, at(cols.alloc), list.y, 'Share of total', S.faint);
    text(frame, at(cols.shares) + 12 - 6, list.y, 'Shares', S.faint);
    text(frame, at(cols.value) + 12 - 5, list.y, 'Value', S.faint);
    text(frame, at(cols.today) + 10 - 5, list.y, 'Today', S.faint);
    const step = positions.length * 2 + 4 <= list.rows ? 2 : 1;
    positions.slice(0, Math.floor((list.rows - 3) / step)).forEach((position, index) => {
      const y = list.y + 1 + index * step;
      const active = index === selected;
      const bg = active ? C.accentSoft : C.bg;
      if (active) rowHighlight(frame, { x: list.x - 1, y, columns: W + 2, rows: 1 });
      text(frame, list.x + 1, y, position.ticker.padEnd(7), on(active ? S.accentBold : S.bold, bg));
      text(frame, list.x + 8, y, truncate(position.name, Math.max(0, nameEnd - 8)), on(S.muted, bg));
      if (cols.spark > 0) {
        const s = series(position.assetId, '1W');
        if (s.state === 'ready') spark(frame, { x: at(cols.spark), y, columns: 14, rows: 1 }, s.value.map((pt) => pt.c), bg);
      }
      if (cols.alloc > 0) {
        bar(frame, { x: at(cols.alloc), y, columns: 12, rows: 1 }, position.allocationPercent / 100, C.accent, bg);
        text(frame, at(cols.alloc) + 13, y, `${Math.round(position.allocationPercent)}%`.padStart(4), on(S.muted, bg));
      }
      text(frame, at(cols.shares), y, shares(position.quantity).padStart(12), on(S.muted, bg));
      text(frame, at(cols.value), y, money(position.valueUsd).padStart(12), on(S.bold, bg));
      const change = percent(position.changePercent);
      pill(frame, at(cols.today) + 10 - change.length - 2, y, change, changeKind(position.changePercent));
    });
    if (positions.length && list.rows - (positions.length * step + 1) >= 6) {
      const y = list.y + list.rows - 5;
      text(frame, list.x + 1, y, 'Allocation', S.faint);
      const parts = positions.slice(0, 7).map((position) => ({ label: position.ticker, value: position.valueUsd }));
      const rest = positions.slice(7).reduce((sum, position) => sum + position.valueUsd, 0);
      if (rest > 0) parts.push({ label: 'Other', value: rest });
      if (cashValueUsd) parts.push({ label: 'Cash', value: cashValueUsd });
      stackedBar(frame, { x: list.x + 1, y: y + 1, columns: W - 2, rows: 2 }, parts);
    }
    if (cashValueUsd !== undefined) {
      const y = list.y + list.rows - 1;
      text(frame, list.x + 1, y, 'Cash'.padEnd(7), S.muted);
      text(frame, list.x + 8, y, 'USDC, ready to buy with', S.faint);
      text(frame, at(cols.value), y, money(cashValueUsd).padStart(12), S.text);
    }
    keycaps(frame, foot, [['a', 'ask oren'], ['↑↓', 'move'], ['enter', 'open'], ['b', 'buy'], ['s', 'sell'], ['/', 'search'], ['t', 'your stack'], ['q', 'quit']], notice);
  }

  function drawStack(frame: Frame, body: Frame['rect'], foot: number, root: string) {
    const s = stackOf(root);
    if (s.state !== 'ready') {
      loadingOrError(frame, body, s, 'Reading your manifests');
      return keycaps(frame, foot, [['esc', 'back']], notice);
    }
    const { repo, tools, stocks, others } = s.value;
    const box = panel(frame, body, `${repo} · ${tools} tools scanned`);
    if (!stocks.length) {
      text(frame, box.x, box.y + 1, 'No public companies Oren trades turned up in this repo.', S.bold);
      text(frame, box.x, box.y + 3, 'Run it from a project folder with a package.json, go.mod, Dockerfile or Terraform.', S.muted);
      return keycaps(frame, foot, [['esc', 'back'], ['q', 'quit']], notice);
    }
    text(frame, box.x, box.y + 1, `${repo} runs on`, S.bold);
    const lead = widthOf(`${repo} runs on`) + 2;
    text(frame, box.x + lead, box.y + 1, truncate('the public companies behind the tools in this repo', Math.max(0, box.columns - lead)), S.faint);
    const most = Math.max(...stocks.map((c) => c.evidence.length));
    const W = box.columns;
    let y = box.y + 3;
    stocks.slice(0, Math.max(1, Math.floor((box.rows - 7) / 3))).forEach((row, index) => {
      const active = index === selected;
      const bg = active ? C.accentSoft : C.bg;
      if (active) {
        rowHighlight(frame, { x: box.x - 1, y, columns: W + 2, rows: 1 });
        fill(frame, { x: box.x - 1, y: y + 1, columns: W + 2, rows: 1 }, C.accentSoft);
        text(frame, box.x - 1, y + 1, '▌', { fg: C.accent, bg: C.accentSoft });
      }
      text(frame, box.x + 1, y, row.ticker!.padEnd(7), on(active ? S.accentBold : S.bold, bg));
      const roomy = W >= 76;
      text(frame, box.x + 8, y, truncate(row.name, roomy ? 13 : W - 34), on(S.text, bg));
      if (roomy) {
        bar(frame, { x: box.x + 22, y, columns: 18, rows: 1 }, row.evidence.length / most, C.accent, bg);
        text(frame, box.x + 41, y, `${row.evidence.length} ${row.evidence.length === 1 ? 'tool' : 'tools'}`, on(S.muted, bg));
      }
      text(frame, box.x + W - 24, y, money(row.price).padStart(12), on(S.bold, bg));
      const change = percent(row.priceChange24h);
      pill(frame, box.x + W - change.length - 2, y, change, changeKind(row.priceChange24h));
      text(frame, box.x + 8, y + 1, truncate(row.evidence.slice(0, 6).join(' · '), W - 10), on(S.muted, bg));
      y += 3;
    });
    if (others.length) {
      text(frame, box.x, y, truncate(`Also behind your code: ${others.map((o) => o.name).join(' · ')}`, W), S.faint);
    }
    text(frame, box.x, box.y + box.rows - 1, 'Matched from your manifests on this machine. Nothing leaves it but the tickers.', S.faint);
    keycaps(frame, foot, [['↑↓', 'move'], ['s', 'save card'], ['x', 'post on X'], ['enter', 'open'], ['b', 'buy'], ['esc', 'back']], notice);
  }

  function drawSearch(frame: Frame, body: Frame['rect'], foot: number) {
    const box = panel(frame, body, 'Find a stock', true);
    const field = { x: box.x, y: box.y, columns: box.columns, rows: 3 };
    const inner = drawBox(frame.cells, field, { border: 'rounded', style: frame.styles.style({ fg: C.faint, bg: C.bg }) });
    text(frame, inner.x + 1, inner.y, '/', S.accentBold);
    Input.Root(
      frame,
      {
        id: 'search',
        label: 'Search stocks',
        value: query,
        placeholder: 'Ticker or company, like NVDA or Apple',
        onValueChange: (value) => {
          query = value;
          selected = 0;
          clearTimeout(searchTimer);
          searchTimer = setTimeout(() => {
            searched = query.trim();
            deps.redraw();
          }, 200);
        },
        onSubmit: () => {
          const hits = results();
          const hit = hits?.state === 'ready' ? hits.value[selected] : undefined;
          if (hit) go({ kind: 'stock', assetId: hit.id });
        },
      },
      (root) => Input.Field(root, { x: inner.x + 3, y: inner.y, columns: inner.columns - 4, rows: 1 }),
    );
    const hits = results();
    const listY = box.y + 4;
    if (hits?.state === 'ready') {
      if (!hits.value.length) text(frame, box.x, listY, `Nothing matches “${searched}”.`, S.muted);
      const W = box.columns;
      hits.value.slice(0, box.rows - 5).forEach((hit, index) => {
        const y = listY + index;
        const active = index === selected;
        const bg = active ? C.accentSoft : C.bg;
        if (active) rowHighlight(frame, { x: box.x - 1, y, columns: W + 2, rows: 1 });
        text(frame, box.x + 1, y, hit.ticker.padEnd(7), on(active ? S.accentBold : S.bold, bg));
        text(frame, box.x + 8, y, truncate(hit.name, W - 36), on(S.muted, bg));
        text(frame, box.x + W - 24, y, money(hit.price).padStart(12), on(S.bold, bg));
        const change = percent(hit.priceChange24h);
        pill(frame, box.x + W - change.length - 2, y, change, changeKind(hit.priceChange24h));
      });
    } else if (hits) {
      loadingOrError(frame, { ...box, y: listY }, hits, 'Searching');
    } else {
      text(frame, box.x, listY, 'Type a ticker or a company name.', S.faint);
    }
    keycaps(frame, foot, [['↑↓', 'move'], ['enter', 'open'], ['esc', 'back']], notice);
  }

  function drawStock(frame: Frame, body: Frame['rect'], foot: number, assetId: string) {
    const detail = stock(assetId);
    if (detail.state !== 'ready') {
      loadingOrError(frame, body, detail, 'Loading');
      return keycaps(frame, foot, [['esc', 'back']], notice);
    }
    const s = detail.value;
    const wide = body.columns >= 100;
    const [left, right] = wide ? split(body, 'columns', [-1, 38], 1) : [body, undefined];
    const box = panel(frame, left, `${s.ticker} · ${s.name}`, true);
    const points = series(assetId, range);
    const pts = points.state === 'ready' ? points.value : [];
    const scrubbing = cursor !== undefined && pts.length > 1;
    const shown = scrubbing ? pts[Math.round(cursor! * (pts.length - 1))] : undefined;
    const price = money(shown?.c ?? s.price);
    const heroBig = bigWidth(price) + 20 <= box.columns && box.rows >= 16;
    text(frame, box.x, box.y, scrubbing ? dateLabel(shown!.t, range) : 'Price', S.muted);
    let x: number;
    if (heroBig) x = bigText(frame, box.x, box.y + 1, price) + 2;
    else x = text(frame, box.x, box.y + 1, price, S.bold) + 2;
    const pillY = box.y + (heroBig ? 2 : 1);
    const first = pts[0]?.c;
    const rangeChange = first && pts.length > 1 ? (((shown?.c ?? pts.at(-1)!.c) - first) / first) * 100 : undefined;
    const end = pill(frame, x, pillY, percent(s.priceChange24h), changeKind(s.priceChange24h));
    text(frame, end + 1, pillY, 'today', S.muted);
    const tabsY = box.y + (heroBig ? 5 : 3);
    let tx = box.x;
    for (const [index, r] of RANGES.entries()) {
      const active = r === range;
      tx = text(frame, tx, tabsY, ` ${r} `, active ? { fg: C.accentText, bg: C.accentTint, bold: true } : S.muted);
      text(frame, tx, tabsY, String(index + 1), S.faint);
      tx += 2;
    }
    if (rangeChange !== undefined) {
      const label = `${percent(rangeChange)} over ${RANGE_WORDS[range]}`;
      text(frame, box.x + box.columns - widthOf(label), tabsY, label, tone(rangeChange));
    }
    const plot = { x: box.x, y: tabsY + 2, columns: box.columns, rows: Math.max(4, box.y + box.rows - tabsY - 2) };
    if (pts.length > 1) areaChart(frame, plot, pts, { range, cursor: scrubbing ? cursor : undefined, price: s.price });
    else if (points.state === 'ready') text(frame, plot.x, plot.y, 'No price history for this range.', S.muted);
    else loadingOrError(frame, plot, points, 'Loading chart');
    if (right) drawSignals(frame, right, assetId);
    keycaps(
      frame,
      foot,
      scrubbing
        ? [['←→', 'scrub'], ['esc', 'done']]
        : [['1-4', 'range'], ['←→', 'scrub'], ['b', 'buy'], ['s', 'sell'], ['a', 'ask oren'], ['esc', 'back']],
      notice,
    );
  }

  function drawSignals(frame: Frame, area: Frame['rect'], assetId: string) {
    const box = panel(frame, area, 'Signals');
    const a = analysis(assetId);
    const held = holding(assetId);
    if (held) {
      const y = box.y + box.rows - 3;
      text(frame, box.x, y, 'Your position', S.muted);
      text(frame, box.x, y + 1, `${shares(held.quantity)}`, S.bold);
      const value = money(held.valueUsd);
      text(frame, box.x + box.columns - widthOf(value), y + 1, value, S.bold);
      text(frame, box.x, y + 2, `${Math.round(held.allocationPercent)}% of your portfolio`, S.faint);
    }
    if (a.state !== 'ready' || !a.value) {
      if (a.state === 'loading') text(frame, box.x, box.y, `${spin()} Reading the signals`, S.muted);
      else text(frame, box.x, box.y, 'No signals for this stock yet.', S.muted);
      return;
    }
    const { opportunityScore, signals, highlights, summary } = a.value;
    const limit = box.y + box.rows - (held ? 4 : 0);
    let y = box.y;
    text(frame, box.x, y, 'Signal score', S.muted);
    const score = String(Math.round(opportunityScore));
    bigText(frame, box.x + box.columns - bigWidth(score), y, score, C.accentText);
    text(frame, box.x, y + 1, 'of 100', S.faint);
    y += 3;
    bar(frame, { x: box.x, y, columns: box.columns, rows: 1 }, opportunityScore / 100);
    y += 2;
    const facts: [string, string, number | undefined][] = [
      ['RSI 14', signals.rsi14?.toFixed(0) ?? '—', undefined],
      ['7 days', percent(signals.momentum7d), signals.momentum7d],
      ['30 days', percent(signals.momentum30d), signals.momentum30d],
    ];
    for (const [label, value, change] of facts) {
      text(frame, box.x, y, label, S.muted);
      text(frame, box.x + box.columns - widthOf(value), y, value, change === undefined ? S.text : tone(change));
      y += 1;
    }
    y += 1;
    for (const highlight of highlights.slice(0, 4)) {
      if (y >= limit) return;
      text(frame, box.x, y, '•', S.accent);
      text(frame, box.x + 2, y++, truncate(highlight, box.columns - 2), S.text);
    }
    y += 1;
    for (const line of wrap(summary, box.columns)) {
      if (y >= limit - 1) break;
      text(frame, box.x, y++, line, S.muted);
    }
    if (y < limit) text(frame, box.x, limit - 1, 'Computed from price data. Not advice.', S.faint);
  }

  function drawTicket(frame: Frame, body: Frame['rect'], foot: number, target: Extract<Screen, { kind: 'ticket' }>) {
    const detail = stock(target.assetId);
    const s = detail.state === 'ready' ? detail.value : undefined;
    const held = holding(target.assetId);
    const p = portfolio();
    const wide = body.columns >= 96;
    const [left, right] = wide ? split(body, 'columns', [52, -1], 1) : [body, undefined];
    const box = panel(frame, left, 'Order', true);
    let y = box.y + 1;
    let x = box.x;
    for (const side of ['buy', 'sell'] as const) {
      const active = side === target.side;
      const label = side === 'buy' ? 'Buy' : 'Sell';
      x = text(frame, x, y, `  ${active ? '●' : '○'} ${label}  `, active ? { fg: C.bright, bg: C.accentTint, bold: true } : { fg: C.muted, bg: C.raised }) ;
    }
    text(frame, x + 2, y, 'tab to switch', S.faint);
    y += 2;
    text(frame, box.x, y, target.side === 'buy' ? 'Amount in USDC' : 'Shares to sell', S.muted);
    y += 1;
    const field = drawBox(frame.cells, { x: box.x, y, columns: Math.min(32, box.columns), rows: 3 }, {
      border: 'rounded',
      style: frame.styles.style({ fg: C.accent, bg: C.bg }),
    });
    text(frame, field.x + 1, field.y, target.side === 'buy' ? '$' : '#', S.accentBold);
    Input.Root(
      frame,
      {
        id: `amount-${target.side}`,
        label: target.side === 'buy' ? 'Amount in USDC' : 'Shares to sell',
        value: amount,
        placeholder: target.side === 'buy' ? '50' : 'max',
        onValueChange: (value) => {
          amount = value;
          ticketError = '';
        },
        onSubmit: () => void submitTicket(target),
      },
      (root) => Input.Field(root, { x: field.x + 3, y: field.y, columns: field.columns - 4, rows: 1 }),
    );
    y += 4;
    const cash = p?.state === 'ready' ? p.value.cashValueUsd : undefined;
    const info =
      target.side === 'buy'
        ? cash !== undefined ? `Cash available: ${money(cash)}` : ''
        : held ? `You hold ${shares(held.availableAmount)} you can sell. Type max to sell all.` : '';
    if (info) text(frame, box.x, y, truncate(info, box.columns), S.muted);
    const estimate = parseAmount(amount);
    if (s?.price && estimate) {
      const line =
        target.side === 'buy'
          ? `About ${shares(estimate / s.price)} at today's price`
          : `About ${money(estimate * s.price)} at today's price`;
      text(frame, box.x, y + 1, line, S.text);
    }
    y += 3;
    if (preparing) text(frame, box.x, y, `${spin()} Getting a quote`, S.accent);
    else if (ticketError) {
      for (const line of wrap(ticketError, box.columns)) text(frame, box.x, y++, line, S.down);
    }
    const note = wrap('Next you sign this exact trade in your Oren wallet. The terminal never holds your keys.', box.columns);
    note.forEach((line, i) => text(frame, box.x, box.y + box.rows - note.length + i, line, S.faint));

    if (right && s) {
      const side = panel(frame, right, `${s.ticker} · ${s.name}`);
      text(frame, side.x, side.y, money(s.price), S.bold);
      const end = pill(frame, side.x + widthOf(money(s.price)) + 2, side.y, percent(s.priceChange24h), changeKind(s.priceChange24h));
      text(frame, end + 1, side.y, 'today', S.muted);
      const month = series(target.assetId, '1M');
      if (month.state === 'ready' && month.value.length > 1) {
        text(frame, side.x, side.y + 2, 'Past month', S.faint);
        areaChart(frame, { x: side.x, y: side.y + 3, columns: side.columns, rows: side.rows - 3 }, month.value, { range: '1M', price: s.price });
      }
    }
    keycaps(frame, foot, [['enter', 'get quote'], ['tab', 'buy / sell'], ['esc', 'back']], notice);
  }

  function drawApprove(frame: Frame, body: Frame['rect'], foot: number, target: Extract<Screen, { kind: 'approve' }>) {
    const { trade } = target;
    const detail = stock(target.assetId);
    const decimals =
      trade.stockDecimals ??
      (detail.state === 'ready' ? detail.value.variants.find((v) => v.mint === trade.stockMint)?.decimals : undefined);
    const phase = tradePhase(status?.status ?? 'prepared', trade.expiresAt, now());
    const verb = trade.side === 'buy' ? 'Buy' : 'Sell';
    const what = trade.side === 'buy' ? money(trade.amountUsd) : shares(trade.amountShares ?? 0);
    const qr = qrCells(trade.approvalUrl!);
    const qrWidth = qr[0]?.length ?? 0;
    const sideBySide = body.columns >= qrWidth + 50;
    const [left, right] = sideBySide ? split(body, 'columns', [qrWidth + 4, -1], 1) : [undefined, body];

    if (left) {
      const box = panel(frame, left, phase === 'waiting' ? 'Scan with your phone' : 'Review', phase === 'waiting');
      if (phase === 'waiting') {
        const top = box.y + Math.max(0, Math.floor((box.rows - qr.length) / 2));
        qr.forEach((row, j) =>
          row.forEach((cell, i) => {
            text(frame, box.x - 1 + i, top + j, '▀', {
              fg: cell.top ? '#000000' : '#ffffff',
              bg: cell.bottom ? '#000000' : '#ffffff',
            });
          }),
        );
      } else {
        const ended = phase === 'failed' || phase === 'expired';
        const mark = phase === 'confirmed' ? '✓' : ended ? '✕' : spin();
        const color = phase === 'confirmed' ? S.up : ended ? S.down : S.accent;
        text(frame, box.x + Math.floor(box.columns / 2), box.y + Math.floor(box.rows / 2), mark, { ...color, bold: true });
      }
    }

    const box = panel(frame, right, `${verb} ${trade.ticker}`, true);
    let y = box.y;
    const line = (value: string, style: StyleInput = S.text) => {
      for (const part of wrap(value, box.columns)) {
        if (y < box.y + box.rows) text(frame, box.x, y++, part, style);
      }
    };
    const minOut =
      trade.side === 'buy'
        ? decimals !== undefined ? `at least ${shares(fromRaw(trade.minOutRaw, decimals))}` : undefined
        : `at least ${money(fromRaw(trade.minOutRaw, 6))}`;
    const terms: [string, string][] = [
      ['Order', `${verb} ${what} of ${trade.ticker}`],
      ...(minOut ? ([['You get', `${minOut}, or the trade doesn't go through.`]] as [string, string][]) : []),
      ['Slippage limit', `${(trade.slippageBps / 100).toFixed(2)}%`],
    ];
    for (const [label, value] of terms) {
      text(frame, box.x, y, label, S.muted);
      for (const part of wrap(value, box.columns - 16)) text(frame, box.x + 16, y++, part, label === 'Order' ? S.bold : S.text);
    }
    if (trade.marketSession && !trade.marketSession.regular) line(trade.marketSession.summary, S.warn);
    y += 1;

    const signed = isSigned(status?.status ?? '');
    const steps: [string, 'done' | 'now' | 'todo' | 'failed'][] = [
      ['Quote ready', 'done'],
      [
        signed
          ? 'Signed in your wallet'
          : phase === 'waiting'
            ? `Sign in your Oren wallet · ${countdown(Date.parse(trade.expiresAt) - now())} left`
            : phase === 'expired'
              ? 'Quote expired before it was signed'
              : phase === 'failed'
                ? 'Not signed'
                : 'Signing in your wallet',
        signed ? 'done' : phase === 'expired' || phase === 'failed' ? 'failed' : 'now',
      ],
      ['Sent to Solana', phase === 'submitting' ? 'now' : phase === 'confirmed' ? 'done' : phase === 'failed' ? 'failed' : 'todo'],
      ['Confirmed on Solana', phase === 'confirmed' ? 'done' : 'todo'],
    ];
    steps.forEach(([label, state], i) => {
      const mark = state === 'done' ? '✓' : state === 'now' ? spin() : state === 'failed' ? '✕' : '○';
      const style = state === 'done' ? S.up : state === 'now' ? S.accentBold : state === 'failed' ? S.down : S.faint;
      text(frame, box.x, y, mark, style);
      text(frame, box.x + 2, y, truncate(label, box.columns - 2), state === 'todo' ? S.faint : state === 'now' ? S.bold : S.text);
      y += 1;
      if (i < steps.length - 1) text(frame, box.x, y++, '│', S.faint);
    });
    y += 1;
    if (phase === 'waiting' && !left) {
      line('Press o to open the review in your browser,', S.accentBold);
      line('or c to copy the link to your phone.', S.muted);
      y += 1;
      line('You review and sign this exact trade in your Oren wallet. Nothing moves until you do.', S.faint);
    } else if (phase === 'waiting') {
      line('Scan to approve on your phone', S.accentBold);
      line('or press o to open it in your browser.', S.muted);
      y += 1;
      line('You review and sign this exact trade in your Oren wallet. Nothing moves until you do.', S.faint);
    } else if (phase === 'submitting' && !signed) {
      line('Waiting for your wallet to sign…', S.accentBold);
    } else if (phase === 'submitting') {
      line('Signed. Sending it to Solana…', S.accentBold);
      line('A sent trade is not filled until Solana confirms it.', S.muted);
    } else if (phase === 'unknown') {
      line(`Oren reports this trade as “${status?.status ?? 'unknown'}”.`, S.text);
      line('Open the review (o) to see where it stands. Nothing here means it filled.', S.muted);
    } else if (phase === 'confirmed') {
      line(`${verb === 'Buy' ? 'Bought' : 'Sold'} ${trade.ticker}. Solana confirmed it.`, { ...S.up, bold: true });
      line('Quoted amounts are estimates. Your balance updates in a moment.', S.muted);
    } else if (phase === 'failed') {
      line('The trade did not go through.', S.down);
      if (status?.message) line(status.message, S.muted);
    } else {
      line('Nothing was traded. Go back and get a new quote.', S.muted);
    }
    if (status?.signature) {
      y += 1;
      const link = `https://solscan.io/tx/${status.signature}`;
      if (y < box.y + box.rows) text(frame, box.x, y++, truncate(link, box.columns), { fg: C.accentText, bg: C.bg, underline: true, link });
    }
    if (!isFinal(phase)) frame.animate();
    keycaps(
      frame,
      foot,
      isFinal(phase) ? [['enter', 'done'], ['esc', 'back']] : [['o', 'open in browser'], ['c', 'copy link'], ['esc', 'back']],
      notice,
    );
  }

  function loadingOrError(frame: Frame, area: Frame['rect'], value: Load<unknown>, label: string) {
    if (value.state === 'error') {
      wrap(value.message, area.columns).forEach((part, i) => text(frame, area.x, area.y + i, part, S.down));
    } else {
      text(frame, area.x, area.y, `${spin()} ${label}`, S.muted);
      frame.animate();
    }
  }

  function spin() {
    return SPINNER[Math.floor(now() / 80) % SPINNER.length];
  }

  return {
    view,
    keys,
    stop: () => {
      stopPolling();
      clearTimeout(searchTimer);
      chat.stop();
    },
    /** Asks the agent, for `oren ask "…"`: now, or once the person has signed in. */
    ask: (question: string) => {
      if (signedIn && screen.kind === 'chat') chat.send(question);
      else pendingQuestion = question;
    },
    screen: () => screen,
  };
}

/** A series' price at time `t`, read between the two closes around it. */
function priceAt(points: readonly Point[], t: number): number {
  let i = points.findIndex((point) => point.t >= t);
  if (i <= 0) return points[Math.max(0, i)].c;
  const [a, b] = [points[i - 1], points[i]];
  return a.c + ((b.c - a.c) * (t - a.t)) / (b.t - a.t || 1);
}
