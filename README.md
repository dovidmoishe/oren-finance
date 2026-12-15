[![Oren — AI-powered tokenized stock trading on Solana](.github/readme/oren-header-solana-1500x500.png)](https://oren.finance)

# Oren

**Oren is an AI trading agent for tokenized stocks on Solana, available on the web and on Solana Seeker.**

Describe how you want to trade. Oren turns your idea into rules you can review, backtest and put to work. Once you start the agent, it checks the market and makes paper trades on its own. You can close the app and come back to see what it did and why.

**[Open Oren](https://oren.finance/app)** · [Get the Android app](https://oren.finance/android) · [Explore markets](https://oren.finance/app/markets) · [Connect an AI assistant](https://oren.finance/agents) · [What’s new](https://oren.finance/changelog)

## Give your agent a rule

> Buy NVIDIA when it closes above its 20-day average. Move back to cash when it closes below it.

**Review the playbook.** Oren writes out what to trade, when to enter and exit, and how much to put into a position. Check the rules and set your limits before you start.

**Backtest the idea.** On the web, choose the stock price or the price of a specific token on CoinGecko. Pick a date range and a starting balance. Compare the result with buying and holding NVIDIA, then open any day to see which rule fired.

**Let the agent run.** Each trading day, Oren checks the latest completed daily prices against your rules. It can buy, sell or stay in cash without another prompt. Open the agent to see its positions, the checks behind its last decision and when it will check again.

Autonomous trading currently uses **paper money**. You can trade real tokens separately from your Solana wallet. Backtests and paper results don’t predict future returns.

## Tokenized stocks in your pocket

On **Solana Seeker**, open Agents to choose a playbook, try it on past prices and start a paper agent. Tap **Why** to see how the agent reached its decision. You can check in from your phone without keeping the app open.

Keep your watchlist on the Android home screen. Tap a ticker to open its chart, compare the token with the underlying stock and share the day’s move as a card.

<p align="center">
  <img src=".github/readme/seeker-watchlist.jpg" width="29%" alt="Oren watchlist widget with three stocks and their daily charts" />
  &nbsp;
  <img src=".github/readme/seeker-comparison.jpg" width="29%" alt="NVIDIA token price, gap to the stock, volume and liquidity in Oren" />
  &nbsp;
  <img src=".github/readme/seeker-card.jpg" width="29%" alt="NVIDIA share card with a chart and a choice of illustrated backgrounds" />
</p>

*Android screenshots captured on December 13, 2026. Prices reflect the time of capture.*

**[Download Oren for Android](https://oren.finance/android)** to install the APK on Seeker or another Android phone. The [release page](https://github.com/dovidmoishe/oren-finance/releases/tag/android-1) lists its SHA-256 checksum.

## What we built for [Long Tail](https://superteam.fun/earn/hackathon/long-tail)

Oren already supported stock research, portfolio tracking and wallet trades. Since December 1, 2026, we’ve extended it in two ways.

- **AI Agents.** You can replay a playbook, start an agent with the same CoinGecko token price series and inspect the prices behind its decisions. Oren also answers questions about token liquidity, trading activity and holders.
- **Seeker Mobile.** We brought Oren to Android with playbooks, agent monitoring, Solana wallet support, a home screen watchlist and share cards.

### How the agent uses CoinGecko

A stock and its token can trade at different prices. If you want your agent to follow the token, Oren identifies it by its Solana address and saves the matching CoinGecko asset with the playbook run. If a required daily price is missing or out of date, the agent waits and checks again.

| What you’re doing | Where the prices come from |
| --- | --- |
| Testing and running a token strategy | CoinGecko supplies daily token prices for the replay and ongoing paper decisions. On the web, open **Prices it read** to see the source, date and price. |
| Following the underlying stock | Oren normally uses the Tokens stock feed. Some ETFs and the QQQ market benchmark use CoinGecko token prices. |
| Checking a new strategy over a longer period | Oren uses historical stock prices from Tiingo to test the rules across periods that can predate the token. |
| Reviewing a wallet trade | Jupiter quotes the swap for your trade size. The quote can differ from the chart price. |

You can also ask **“How many wallets hold the NVIDIA token, and how has that changed this month?”** Oren uses CoinGecko to show holder growth, the share held by the ten largest wallets, pool liquidity and recent buys and sells where available. One person can own several wallets, and a custodian can hold tokens for many people.

[Data provided by CoinGecko](https://www.coingecko.com/en/api) · [Stock market data from Tokens](https://tokens.xyz)

## Research and trade on Solana

Search by company or ticker, read the news, set a price alert or ask Oren to explain a market signal. You can also explore public portfolios and review a proposed basket based on another trader’s holdings.

Connect a wallet to see supported holdings, USDC, portfolio performance and transaction history. You can buy or sell a tokenized stock, review a basket, or set a limit order. For a swap, Oren requests a quote from Jupiter and shows the terms before you sign. The quoted trade price can differ from the market price on a chart.

On Android, **Solana Mobile Wallet Adapter** lets you connect and sign in with a compatible wallet. When you review a trade, the wallet opens for your signature and then returns you to Oren. Embedded wallets are also supported.

With [Oren connected to an AI assistant](https://oren.finance/agents), you can research holdings and request trades in conversation. Where quick trading is available, you can grant limited permission for eligible trades and revoke it later.

<details>
<summary><strong>Run Oren locally</strong></summary>

For developers with permission under the [license](LICENSE). You’ll need Node.js 22, pnpm 11.22.0 and a PostgreSQL database.

**1. Start the API**

From the repository root, run `cd apps/api` and copy [apps/api/.env.example](apps/api/.env.example) to `.env`. Set `PORT=3001`, `POSTGRES_URL`, `TOKENS_API_KEY`, `ALCHEMY_API_KEY` and `COINGECKO_API_KEY`. Use the CoinGecko base URL for your plan. Keep provider keys on the server.

```sh
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:sync-stocks
pnpm start:dev
```

**2. Open the web app**

In another terminal, run `cd apps/web` from the repository root. Copy [apps/web/.env.example](apps/web/.env.example) to `.env.local` and set `NEXT_PUBLIC_OREN_API_URL=http://localhost:3001/api`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Visit [localhost:3000/app](http://localhost:3000/app). For sign-in, configure Privy in both environment files using the same app ID. Keep the app secret in the API only. Default chat uses `OPENAI_API_KEY`.

**3. Optional features**

- For paper agents, set `STRATEGY_PAPER_ENABLED=true` in the API and `NEXT_PUBLIC_STRATEGIES_ENABLED=true` in the web app. Drafting new playbooks also needs `CENCORI_API_KEY` and daily stock history in `STRATEGY_HISTORY_DIR`. Restart both services after changing settings.
- For Android, follow the [mobile setup guide](apps/mobile/README.md) using [apps/mobile/.env.example](apps/mobile/.env.example). The local demo uses sample data and Solana devnet.

</details>

## License

© 2026 Oren. This repository is available for viewing under the [Oren Proprietary License](LICENSE). Running, modifying or redistributing the software requires written permission.
