# Solana stock holder observations

## Verification on 2026-12-12

The configured Pro API key returned Token Info, both chart intervals and 40 ranked wallets for each verified catalog mint below. The sample used 10 xStocks and three Ondo variants. NFLX and COIN replaced SPY and QQQ because the curated stock list did not supply the two ETF tickers in this run.

| Token | Daily points | Weekly points | Nonempty labels out of 40 |
| --- | ---: | ---: | ---: |
| NVDAx | 27 | 77 | 5 |
| TSLAx | 27 | 77 | 2 |
| AAPLx | 27 | 77 | 2 |
| MSFTx | 26 | 74 | 2 |
| GOOGLx | 27 | 76 | 4 |
| AMZNx | 25 | 76 | 4 |
| METAx | 26 | 77 | 1 |
| CRCLx | 27 | 77 | 4 |
| NFLXx | 23 | 67 | 2 |
| COINx | 26 | 76 | 6 |
| NVDAon | 23 | 45 | 0 |
| TSLAon | 20 | 42 | 0 |
| AAPLon | 20 | 27 | 0 |

**Decision** Keep investor interpretation off for these observations. Labels were LP or an ambiguous numeric string. The NVDAx smoke run left 36 of 40 addresses unknown. A missing label establishes nothing about the owner.

## Collection and release

Apply migrations 0059 through 0061 before starting the API. With CoinGecko configured, the six-hour job divides the sorted catalog into at least four batches of up to 200 assets. It picks one verified variant per asset, preferring xStocks. Only wallet rankings need scheduled snapshots. At 421 supported assets the daily baseline is 421 ranking requests plus contract resolution and retries. A tester read can fill today's ranking before the worker reaches it.

The stock card and agent share a ten-minute read cache. For viewed mints, refresh Token Info and the daily chart at most hourly and maximum history at most daily. Expire cached provider rows after seven days without refresh. A provider outage can return stale cached data. Missing exact comparison days stay unavailable. The study can use counts already known when a ranking was recorded. No extra count requests run for research and a later chart cannot fill a past decision. Check the scheduled, covered and catalog counts in the job logs. A batch larger than the daily capacity of 800 assets stretches collection across days.

The API role only reads reviewed classifications. A reviewer must record an address, class, evidence source and note in holder_infra_addresses. Accept issuer, exchange and pool evidence from the operator or verified on-chain program ownership. Never infer investor status from an absent label. Exclude Oren account and wallet records from reviews. Changes apply to subsequent snapshots. Keep ranked rows for 180 days and retain daily aggregates.

Require all 40 ranks classified and at least ten investors for investor concentration. HHI normalizes over observed investor supply. Flow uses the change in each matched balance relative to its current balance times its current share of supply. Require at least ten matches and two complete rankings seven days apart. A ranking change cannot establish a trade. Review at least two weeks of data before expanding the tester audience.

Any signed-in user gets the public aggregates on the stock card and in the agent: holder count, 7- and 30-day growth, the supply split by rank and the daily count history. The wallet ranking, reviewed classes and investor concentration and flow stay limited to STRATEGY_USERS even if strategies open more widely. Confirm account-specific storage and display rights and privacy review before widening that. See [CoinGecko licensing](https://support.coingecko.com/articles/1043089972-what-are-the-differences-between-commercial-and-custom-licenses).

## Offline study

From api with validated configuration and cached daily prices, run
`pnpm exec ts-node --transpile-only scripts/holder-study.ts nvidia NVDA`.
The first argument identifies the catalog asset. The second selects cached underlying prices and must match the verified xStock symbol. The study reads local observations and prices and submits no orders.

Compare a positive 20-session price change alone, with positive 30-day holder growth, with nonnegative seven-day matched flow, and with both filters. Missing observations disable the affected comparison. Each observation enters only a later session. Chart backfills cannot create historical as-of records. The study requires at least 90 observations and 90 days of overlapping sessions. Prefer 180 days and repeat across assets and unseen windows with realistic costs before considering a strategy change.

This research does not enable holder rules in production. Approval still requires evidence of incremental value, session parity across replay and paper execution, recorded checks, normal strategy gates and explicit user approval. Opportunity weights remain unchanged.
