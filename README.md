[![Oren — AI-powered tokenized stock trading on Solana](showcase/oren-header-solana-1500x500.png)](https://oren.finance)

# Oren

Oren helps you research tokenized stocks, test an investing idea with paper money, and trade from your Solana wallet. Start with a company you know or a question about what you already own.

**[Open Oren](https://oren.finance/app)** · [Explore markets](https://oren.finance/app/markets) · [Connect an AI assistant](https://oren.finance/agents) · [What’s new](https://oren.finance/changelog)

## One ticker, two prices

Imagine checking NVIDIA on a Sunday. The US stock market is closed, but a token that tracks NVIDIA can still trade on Solana. Which price are you looking at?

Open **NVDA** in Oren. The chart shows the stock. Under **Token vs stock**, you can see the token’s symbol, its issuer, the price CoinGecko reports and the gap to the stock reference. Check the trading volume and pool liquidity before you decide what that gap means.

You can also ask Oren in plain English.

> How does the NVIDIA token compare with the stock? Show me the recent buys and sells, and tell me when the data was updated.

## Turn an idea into a paper agent

> Follow NVIDIA. Hold it while it closes above its 20-day moving average. Otherwise, stay in cash.

1. **Review the playbook.** Oren turns your idea into rules you can read. Check the assets, the conditions for buying and selling, and the limits.
2. **Choose the price to follow.** Use the stock market feed or the token’s daily price from CoinGecko. The choice matters when the two move apart.
3. **Try it on history.** Pick a period and an amount of paper money. Compare the result with buying and holding, then open a day to see what the agent would have done and why.
4. **Start it on paper.** The agent checks completed daily prices during US market sessions. Ask it which close it used and what would change its next decision.

Paper agents simulate trades. They never spend your wallet balance. Historical results don’t predict future returns.

## Tokenized stocks in your pocket

On Solana Seeker and other Android phones, follow your watchlist from the home screen. Tap a stock to explore its chart, compare the token with the stock, or turn the day’s move into a share card.

<p align="center">
  <img src="showcase/seeker-watchlist.jpg" width="29%" alt="Oren watchlist widget with three stocks and their daily charts" />
  &nbsp;
  <img src="showcase/seeker-comparison.jpg" width="29%" alt="NVIDIA token price, gap to the stock, volume and liquidity in Oren" />
  &nbsp;
  <img src="showcase/seeker-card.jpg" width="29%" alt="NVIDIA share card with a chart and a choice of illustrated backgrounds" />
</p>

*Android screenshots captured on December 13, 2026. Prices reflect the time of capture.*

## How Oren uses the CoinGecko API

Oren looks up a stock’s token by its Solana mint address. Two tokens can share a ticker, so the address helps identify the asset behind a price.

| In Oren | What CoinGecko provides |
| --- | --- |
| Token vs stock | Token price, 24-hour change, volume and market cap when available. Oren compares the token price with a separate stock reference. |
| Market research | Liquidity and recent buy and sell counts from Solana trading pools. These counts measure swaps, not unique people. |
| Holder activity | Wallet counts, changes over 7 and 30 days, and the share of supply held by the largest wallets. Custodians can hold tokens for many people. |
| Paper agents | Historical daily prices for token-based rules and the tokenized QQQ market benchmark. You can inspect the source and session behind a decision. |

When you start a token-priced agent from a replay, Oren checks that the price sources still match. If a required close is missing or stale, the agent waits and checks again. It won’t silently switch to the stock price.

[Data provided by CoinGecko](https://www.coingecko.com/en/api) · [Stock market data from Tokens](https://tokens.xyz)

## How Oren uses Solana

Connect a wallet to see supported holdings, USDC, portfolio performance and transaction history. You can buy or sell a tokenized stock, review a basket, or set a limit order. For a swap, Oren requests a quote from Jupiter and shows the terms before you sign. The quoted trade price can differ from the market price on a chart.

On Android, **Solana Mobile Wallet Adapter** lets you connect and sign in with a compatible wallet. When you review a trade, the wallet opens for your signature and then returns you to Oren. Embedded wallets are also supported.

With [Oren connected to an AI assistant](https://oren.finance/agents), you can research holdings and request trades in conversation. Where quick trading is available, you can grant limited permission for eligible trades and revoke it later.

## What’s new since December 1, 2026

Oren already supported stock research, portfolio tracking and trading. In December we added the Android app for Seeker, the watchlist widget and share cards. We also added historical replays for agent playbooks, the choice of CoinGecko token prices for paper agents, and a record of the prices behind their decisions. Stock research now includes Solana pool activity and holder trends.

<details>
<summary><strong>Run Oren locally</strong></summary>

For developers with permission under the [license](LICENSE). You’ll need Node.js 22, pnpm 11.22.0 and a PostgreSQL database.

**1. Start the API**

From the repository root, run `cd api` and copy [api/.env.example](api/.env.example) to `.env`. Set `PORT=3001`, `POSTGRES_URL`, `TOKENS_API_KEY`, `ALCHEMY_API_KEY` and `COINGECKO_API_KEY`. Use the CoinGecko base URL for your plan. Keep provider keys on the server.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:sync-stocks
pnpm start:dev
```

**2. Open the web app**

In another terminal, run `cd app` from the repository root. Copy [app/.env.example](app/.env.example) to `.env.local` and set `NEXT_PUBLIC_OREN_API_URL=http://localhost:3001/api`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Visit [localhost:3000/app](http://localhost:3000/app). For sign-in, configure Privy in both environment files using the same app ID. Keep the app secret in the API only. Default chat uses `OPENAI_API_KEY`.

**3. Optional features**

- For paper agents, set `STRATEGY_PAPER_ENABLED=true` in the API and `NEXT_PUBLIC_STRATEGIES_ENABLED=true` in the web app. Drafting new playbooks also needs `CENCORI_API_KEY` and daily stock history in `STRATEGY_HISTORY_DIR`. Restart both services after changing settings.
- For Android, follow the [mobile setup guide](mobile/README.md) using [mobile/.env.example](mobile/.env.example). The local demo uses sample data and Solana devnet.

</details>

## License

© 2026 Oren. This repository is available for viewing under the [Oren Proprietary License](LICENSE). Running, modifying or redistributing the software requires written permission.
