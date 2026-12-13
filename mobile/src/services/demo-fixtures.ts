/**
 * Local fixtures for demo mode (no API configured). Values are illustrative
 * sample data for UI work only and are labelled as demo data in the app.
 */
import type {
  StockCoinGeckoQuote,
  AgentArtifact,
  AgentDisplayMessage,
  AgentModelsResponse,
  AgentRequest,
  AgentStreamEvent,
  ChartRange,
  ExecutionPreparedTransaction,
  MarketCandle,
  PortfolioSummary,
  QuoteResponse,
  StockDetail,
  StockSummary,
} from '@/types'

export const demoStocks: StockSummary[] = [
  { assetId: 'nvidia', ticker: 'NVDA', name: 'NVIDIA', priceUsd: 187.42, change24hPct: 1.8, liquidityUsd: 2_100_000 },
  { assetId: 'apple', ticker: 'AAPL', name: 'Apple', priceUsd: 231.1, change24hPct: -0.4, liquidityUsd: 1_650_000 },
  { assetId: 'tesla', ticker: 'TSLA', name: 'Tesla', priceUsd: 342.75, change24hPct: 3.2, liquidityUsd: 1_920_000 },
  {
    assetId: 'sp500',
    ticker: 'SPY',
    name: 'SPDR S&P 500 ETF',
    category: 'etf',
    priceUsd: 601.3,
    change24hPct: 0.3,
    liquidityUsd: 3_400_000,
  },
  {
    assetId: 'invesco-qqq',
    ticker: 'QQQ',
    name: 'Invesco QQQ',
    category: 'etf',
    priceUsd: 522.8,
    change24hPct: 0.6,
    liquidityUsd: 2_700_000,
  },
]

export function demoStockDetail(assetId: string): StockDetail {
  const stock = demoStocks.find((s) => s.assetId === assetId) ?? demoStocks[0]
  return {
    ...stock,
    sector: stock.category === 'etf' ? 'Index fund' : 'Technology',
    marketData: { source: 'Demo data', retrievedAt: new Date().toISOString() },
    variants: [
      {
        mint: 'Xs' + stock.ticker.padEnd(8, 'x') + 'DemoMint1111111111111111111',
        symbol: `${stock.ticker}x`,
        name: `${stock.name} xStock`,
        issuer: 'Backed',
        liquidity: stock.liquidityUsd,
        tradable: true,
      },
    ],
  }
}

export function demoCandles(assetId: string, range: ChartRange): MarketCandle[] {
  const stock = demoStocks.find((s) => s.assetId === assetId) ?? demoStocks[0]
  const points = range === '1D' ? 78 : range === '1W' ? 70 : 90
  const stepMs = range === '1D' ? 5 * 60_000 : range === '1W' ? 2 * 3_600_000 : 86_400_000
  const end = Date.now()
  let seed = stock.ticker.charCodeAt(0) + points
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280
    return seed / 233280
  }
  let price = (stock.priceUsd ?? 100) * 0.96
  const series = Array.from({ length: points }, (_, index) => {
    const open = price
    price = Math.max(1, price * (1 + (random() - 0.47) * 0.012))
    return {
      timestamp: new Date(end - (points - index) * stepMs).toISOString(),
      open,
      high: Math.max(open, price) * 1.002,
      low: Math.min(open, price) * 0.998,
      close: price,
    }
  })
  // Rescale so the series ends exactly at the quoted price, as a live chart would.
  const scale = (stock.priceUsd ?? price) / series[series.length - 1].close
  return series.map((c) => ({
    ...c,
    open: c.open * scale,
    high: c.high * scale,
    low: c.low * scale,
    close: c.close * scale,
  }))
}

export function demoPortfolio(wallet: string): PortfolioSummary {
  const holdings = [
    { stock: demoStocks[0], quantity: 1.25 },
    { stock: demoStocks[3], quantity: 0.4 },
    { stock: demoStocks[1], quantity: 0.6 },
  ]
  const positionsValue = holdings.reduce((sum, h) => sum + h.quantity * (h.stock.priceUsd ?? 0), 0)
  const cash = 120
  const total = positionsValue + cash
  return {
    wallet,
    totalValueUsd: total,
    availableValueUsd: total,
    lockedValueUsd: 0,
    cashValueUsd: cash,
    updatedAt: new Date().toISOString(),
    positions: holdings.map(({ stock, quantity }) => {
      const value = quantity * (stock.priceUsd ?? 0)
      return {
        assetId: stock.assetId,
        ticker: stock.ticker,
        name: stock.name,
        quantity,
        availableQuantity: quantity,
        lockedQuantity: 0,
        priceUsd: stock.priceUsd ?? 0,
        valueUsd: value,
        availableValueUsd: value,
        lockedValueUsd: 0,
        allocationPct: (value / total) * 100,
        change24hPct: stock.change24hPct,
      }
    }),
  }
}

function demoQuote(stock: StockSummary, amountUsd: number): QuoteResponse {
  const price = stock.priceUsd ?? 100
  return {
    id: `demo-quote-${Date.now()}`,
    assetId: stock.assetId,
    ticker: stock.ticker,
    side: 'buy',
    variant: { mint: 'demo', symbol: `${stock.ticker}x`, name: `${stock.name} xStock`, tradable: true },
    inputMint: 'USDC',
    outputMint: 'demo',
    inputSymbol: 'USDC',
    outputSymbol: `${stock.ticker}x`,
    inputAmount: amountUsd,
    outputAmount: amountUsd / price,
    estimatedPriceUsd: price,
    amountUsd,
    priceImpactPercent: 0.08,
    networkFeeUsd: 0.002,
    slippageBps: 50,
    provider: 'Jupiter',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    quotedAt: new Date().toISOString(),
  }
}

function demoPrepared(quote: QuoteResponse, wallet: string): ExecutionPreparedTransaction {
  return {
    executionId: `demo-exec-${Date.now()}`,
    quoteId: quote.id,
    wallet,
    transaction: '',
    provider: quote.provider,
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
  }
}

function pickStock(message: string) {
  const text = message.toLowerCase()
  return (
    demoStocks.find((s) => text.includes(s.ticker.toLowerCase()) || text.includes(s.name.toLowerCase())) ??
    demoStocks[0]
  )
}

function demoReply(request: AgentRequest): {
  text: string
  tools: { name: string; label: string; artifact?: AgentArtifact }[]
} {
  const text = request.message.toLowerCase()
  const stock = pickStock(text)
  if (text.includes('portfolio') || text.includes('holding')) {
    return {
      text: 'Here is your portfolio. Most of it sits in NVDA, so a move in chip stocks moves your total the most.',
      tools: [
        {
          name: 'getPortfolio',
          label: 'Reading your portfolio',
          artifact: { type: 'portfolio', data: demoPortfolio(request.walletAddress) },
        },
      ],
    }
  }
  if (text.includes('buy') || text.includes('trade')) {
    const amount = Number(text.match(/\$?(\d+(?:\.\d+)?)/)?.[1] ?? 25)
    const quote = demoQuote(stock, amount)
    return {
      text: `I found a route for **$${amount.toFixed(2)} of ${stock.ticker}** through Jupiter. Check the amounts, then sign in your wallet. Nothing moves until you sign.`,
      tools: [
        { name: 'getSwapQuote', label: 'Getting a quote', artifact: { type: 'quote', data: quote } },
        {
          name: 'prepareSwap',
          label: 'Preparing the trade',
          artifact: { type: 'prepared_swap', data: demoPrepared(quote, request.walletAddress) },
        },
      ],
    }
  }
  return {
    text: `**${stock.name}** is at $${stock.priceUsd?.toFixed(2)}, ${stock.change24hPct && stock.change24hPct >= 0 ? 'up' : 'down'} ${Math.abs(stock.change24hPct ?? 0).toFixed(1)}% today. The tokenized version trades close to the stock, and the pool has enough depth for small orders. Want me to set an alert or get a quote?`,
    tools: [
      {
        name: 'getStock',
        label: 'Looking up the stock',
        artifact: { type: 'stock', data: demoStockDetail(stock.assetId) },
      },
    ],
  }
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })

/** Chat models across every provider the catalog has, for UI work without an API. */
export function demoAgentModels(selected = 'fast'): AgentModelsResponse {
  const model = (id: string, label: string, provider: string, providerName: string, weight: number, canAuthor: boolean) => ({
    id,
    label,
    provider,
    providerName,
    weight,
    canAuthor,
  })
  return {
    models: [
      model('fast', 'Fast', 'openai', 'OpenAI', 1, false),
      model('gpt-5.5', 'GPT-5.5', 'openai', 'OpenAI', 6, true),
      model('claude-sonnet', 'Claude Sonnet', 'anthropic', 'Anthropic', 3, false),
      model('claude-opus', 'Claude Opus', 'anthropic', 'Anthropic', 6, true),
      model('gemini-hydrogen', 'Gemini 4 Hydrogen', 'google', 'Google', 2, true),
      model('grok', 'Grok 4.7', 'xai', 'xAI', 2, false),
    ],
    selected,
    defaultModel: 'fast',
    allowance: { limit: 50, used: 8, remaining: 42, resetsAt: null },
  }
}

export async function demoAgentStream(
  request: AgentRequest,
  onEvent: (event: AgentStreamEvent) => void,
  signal?: AbortSignal,
) {
  const turnId = `demo-turn-${Date.now()}`
  const threadId = request.threadId ?? `demo-thread-${Date.now()}`
  let sequence = 0
  const base = () => ({ turnId, sequence: sequence++, timestamp: new Date().toISOString() })
  const reply = demoReply(request)
  const assistant: AgentDisplayMessage = {
    id: `${turnId}-assistant`,
    role: 'assistant',
    content: '',
    createdAt: new Date().toISOString(),
    streaming: true,
  }

  onEvent({ ...base(), type: 'turn_started', threadId, message: assistant })
  const artifacts: AgentArtifact[] = []
  for (const [index, tool] of reply.tools.entries()) {
    const callId = `${turnId}-tool-${index}`
    onEvent({ ...base(), type: 'tool_started', callId, toolName: tool.name, label: tool.label })
    await wait(650, signal)
    if (tool.artifact) artifacts.push(tool.artifact)
    onEvent({ ...base(), type: 'tool_completed', callId, toolName: tool.name, artifact: tool.artifact })
  }
  for (const word of reply.text.split(/(?<=\s)/)) {
    await wait(28, signal)
    onEvent({ ...base(), type: 'assistant_delta', delta: word })
  }
  onEvent({
    ...base(),
    type: 'turn_completed',
    threadId,
    message: { ...assistant, content: reply.text, streaming: false, artifacts },
    artifacts,
  })
}

/** A labelled stand-in for CoinGecko's token price, a little above the demo stock price. */
export function demoCoinGeckoQuote(assetId: string): StockCoinGeckoQuote {
  const stock = demoStocks.find((s) => s.assetId === assetId) ?? demoStocks[0]
  const stockPrice = stock.priceUsd ?? 100
  const priceUsd = +(stockPrice * 1.004).toFixed(2)
  return {
    assetId: stock.assetId,
    coinId: `${stock.assetId}-xstock`,
    priceUsd,
    change24hPct: stock.change24hPct,
    volume24hUsd: 1_250_000,
    stockPriceUsd: stockPrice,
    gapPct: (priceUsd / stockPrice - 1) * 100,
    updatedAt: new Date().toISOString(),
    url: 'https://www.coingecko.com',
  }
}
