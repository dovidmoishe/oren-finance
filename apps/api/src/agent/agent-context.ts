import type {
  AgentPageContext,
  AgentPortfolioContext,
} from '../../types/agent';
import type { Portfolio } from '../../types/portfolio';
import { DRIP_AGENT_GUIDANCE, OREN_AGENT_PROMPT } from './agent.prompt';
import type { AgentSurface } from './agent.service';

export function portfolioToContext(
  portfolio: Portfolio,
): AgentPortfolioContext {
  return {
    totalValueUsd: portfolio.totalValueUsd,
    availableValueUsd: portfolio.availableValueUsd,
    lockedValueUsd: portfolio.lockedValueUsd,
    cashValueUsd: portfolio.cashValueUsd,
    changeUsd: portfolio.absoluteChangeUsd,
    changePct: portfolio.percentChange,
    positions: portfolio.positions.map((position) => ({
      assetId: position.assetId,
      ticker: position.ticker,
      name: position.name,
      quantity: position.quantity,
      valueUsd: position.valueUsd,
      allocationPct: position.allocationPercent,
      change24hPct: position.priceChange24h,
    })),
    updatedAt: portfolio.updatedAt.toISOString(),
  };
}

export function buildInstructions(
  walletAddress: string,
  context?: AgentPageContext,
  portfolio?: AgentPortfolioContext,
  options?: { includeDrip?: boolean; surface?: AgentSurface },
): string {
  const sections = [OREN_AGENT_PROMPT];
  sections.push(
    'For a swing-trade investigation, call getTradingSkill with factor-research, data-validation, or risk-journal as appropriate. Follow its guidance using tools available in this session. Base conclusions on tool results.',
  );
  if (options?.includeDrip) sections.push(DRIP_AGENT_GUIDANCE);
  else
    sections.push(
      'Writer opinions are not available on this turn. If the user asks what people or writers are saying, or for sentiment, say that plainly. Do not answer from the news feed, from Oren technical analysis, or from an opportunity score and present it as those opinions, Drip, Drip Stack, or sentiment.',
    );
  sections.push(walletSection(walletAddress));
  if (options?.surface === 'terminal') sections.push(TERMINAL_SECTION);
  if (options?.surface === 'telegram') sections.push(TELEGRAM_SECTION);

  if (portfolio) {
    sections.push(portfolioSection(portfolio));
  } else {
    sections.push(
      'Portfolio snapshot: unavailable for this turn. Call getPortfolio with the connected wallet before sizing trades or giving holdings-specific advice.',
    );
  }

  if (context) {
    const asset =
      context.page === 'stock' && context.assetId
        ? ` The user is viewing stock asset ${context.assetId}.`
        : '';
    sections.push(
      `Interface context: the user is currently on the ${context.page} page.${asset} Use this only to make the response more relevant; do not claim you inspected page data without a tool call.`,
    );
  }

  return sections.join('\n\n');
}

const TERMINAL_SECTION = [
  'Surface: the user is in the Oren terminal app (npx oren-finance), a text-only interface in their shell.',
  '- Write plain sentences, short bullet lists and **bold** only. No tables, images, HTML, details blocks or links to app pages.',
  '- Tools that build wallet transactions are not available here. When the user asks to buy or sell, call getSwapQuote. The terminal shows the quote and lets the user send it to their Oren wallet, where they review and sign it.',
  '- After a quote, say in one sentence that they can press enter to send it to their Oren wallet for approval. Never say a trade was placed, sent or filled.',
  '- Limit orders, baskets, copy portfolios and vault locks are only in the Oren app. Say so in one sentence when asked.',
].join('\n');

const TELEGRAM_SECTION = [
  'Surface: the user is chatting with the Oren bot in Telegram. Replies arrive as plain text messages on their phone.',
  '- Write short plain sentences and simple lists that start with "- ". No markdown: no **bold**, headings, tables, code blocks, details blocks, images or HTML. The only link you write is an approvalUrl from prepareTrade, as the bare URL.',
  '- To buy or sell when prepareTrade is available: call prepareTrade. In mode "delegated", give the ticker, the amount and the minimum received, and ask the user to reply to confirm; call executeTrade only after they confirm in a new message. Otherwise give the main numbers and the approvalUrl, and say they approve that one trade in Oren. Relay its message in your own words when it has one.',
  '- When prepareTrade is not available, call getSwapQuote, give the main numbers, and say they can place it in the Oren app.',
  '- Say a trade filled only when executeTrade or getTradeStatus reports status "confirmed". "broadcast" or "pending" means it was sent and Solana has not confirmed it yet.',
  '- In-chat signing uses the signing grant from Settings, with its per-trade and daily limits, and the user turns it on for this chat under Telegram in Settings for 7 days at a time. When prepareTrade says signing is not active, say that in one sentence.',
  '- Limit orders, baskets, copy portfolios and vault locks are only in the Oren app. Say so in one sentence when asked.',
  '- The user can send /agents to list their agents, /pause or /resume with an agent name, and /new to start a fresh conversation.',
].join('\n');

function walletSection(walletAddress: string): string {
  return [
    'Connected wallet context:',
    `- Solana wallet: ${walletAddress}`,
    '- The user is already connected in the Oren app. Never ask them to paste a wallet address or connect a wallet.',
    '- Tools always act on this connected wallet; you never pass a wallet address to a tool.',
  ].join('\n');
}

function portfolioSection(portfolio: AgentPortfolioContext): string {
  const topHoldings = [...portfolio.positions]
    .sort((left, right) => right.valueUsd - left.valueUsd)
    .slice(0, 8)
    .map(
      (position) =>
        `${position.ticker} ${position.allocationPct.toFixed(1)}% ($${formatUsd(position.valueUsd)})`,
    )
    .join(', ');

  const lines = [
    'Observed portfolio snapshot (from Oren services):',
    `- Total value: $${formatUsd(portfolio.totalValueUsd)}`,
    `- Available: $${formatUsd(portfolio.availableValueUsd)} | Locked: $${formatUsd(portfolio.lockedValueUsd)} | Cash: $${formatUsd(portfolio.cashValueUsd ?? 0)}`,
  ];

  if (portfolio.changeUsd !== undefined && portfolio.changePct !== undefined) {
    lines.push(
      `- Recent change: ${portfolio.changeUsd >= 0 ? '+' : ''}$${formatUsd(Math.abs(portfolio.changeUsd))} (${portfolio.changePct >= 0 ? '+' : ''}${portfolio.changePct.toFixed(2)}%)`,
    );
  }

  if (topHoldings) {
    lines.push(`- Top holdings: ${topHoldings}`);
  } else {
    lines.push('- Top holdings: none (cash-only or empty portfolio)');
  }

  if (portfolio.updatedAt) {
    lines.push(`- Snapshot time: ${portfolio.updatedAt}`);
  }

  lines.push(
    '- Use this snapshot for concentration, sizing, and personalized advice. Call getPortfolio before preparing trades or quotes if balances may have changed.',
  );

  return lines.join('\n');
}

function formatUsd(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
