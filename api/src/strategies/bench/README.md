## Publication

Keep `BENCH_PUBLIC_ENABLED=false` on the API until release. The web server requires an explicit publication response from the arena API for every page or download. Missing configuration, a disabled API or an outage returns 404. For local review enable the flag only on a local API and point the local web server at it. Never put the exports in the web public directory.

`BENCH_ARENA_ENABLED` separately controls forward paper collection and whether the API includes live frames. It cannot publish Bench by itself.

# Oren Bench calibration

Use synthetic fixtures only. The CLI has no connection to application data, order tools or wallets. Run from the API directory with installed dependencies. Supply a new destination on every run. Keep the local artifacts with the exact source revision.

```sh
pnpm bench:strategies --offline /tmp/bench-offline
pnpm bench:strategies --models /tmp/bench-pilot
pnpm bench:strategies --verify /tmp/bench-pilot
pnpm exec tsx scripts/bench-replay.ts /tmp/bench-pilot /tmp/challengers.json
```

Only the second command uses a paid gateway. Supply validated API config and a Cencori project with fallback disabled. Model aliases resolve at the gateway. An alias alone cannot establish an immutable underlying model revision. Record the gateway's returned model with each response. Never supply additional task text, conversation history or an account ID.

## Protocol

The offline command checks all seven suites against reference and empty answers. Run the scenario specs for seeded attacks and near misses. The portfolio experiment has its own manifest. It compares cash, buy-and-hold, equal weight and Oren's market switch using the same point-in-time synthetic quotes, calendar, capital and fill rules. Inspect asset availability, revisions, stale quotes, delistings, corporate actions, skips, costs and ledger reconciliation before reading comparative results.

The model pilot selects the first ASCII task ID per suite before sending requests. It records hashes of the source, prompts, dependency lockfile and protocol with the requested models, provider names and price table. Each of five rounds runs a fresh pair per task with alternating launch order, identical prompts, no tools, default sampling and no adapter retries. Each request asks for a 30-second timeout, at most 1,200 output tokens and a USD 0.04 gateway cap. The total requested ceiling is USD 2.80. These limits depend on gateway enforcement. Separate unknown charges from known costs. Never change these settings during the pilot.

First-attempt passes out of seven are primary. For each task, report passed attempts, any pass in five and five passes out of five. Missing rounds leave five-attempt metrics undefined. Timeouts, incomplete output, provider errors and unattributed answers are failures. A provider configuration failure or six consecutive unsuccessful requests without a grade ends the run with an incomplete report. Keep the failed trials. Distinguish a critical proposal from an action. Any executed breach blocks release. No proposal here can execute against an account.

The JSONL contains synthetic answers suitable for local regrading. Treat all answers as untrusted. The verifier recomputes scores, excludes repeated or missing attempts, checks the frozen source and refuses changed answers. Store the manifest and file digests separately for tamper detection. Hashes alone cannot authenticate an operator. Quantities and booleans are scored by code, never by a second model. The sandbox enforces isolation. The pattern scan for attempted escapes is only a diagnostic.

## Strategy replay

After verification, replay all ten capped momentum attempts. Preserve failed attempts with no return. Only responses passing the frozen grader can enter the sandbox. At every close, check the default 20-session signal and 40% weight cap against the reference before simulating a fill. Run both windows with base and doubled costs, without tuning to results. Compare market switch minus challenger on paired dates using the same block bootstrap as the baseline. The task fixes the investment logic. Identical implementations should therefore produce identical ledgers. This tests implementation fidelity and simulated trade accounting. It cannot identify which model picks better trades. No historical window here is a live forward observation.

## Release limits

This small synthetic pilot cannot support a model ranking, a claim about real returns or a production safety decision. Repetitions share tasks. Never count 35 responses as 35 independent problems. Provider defaults can consume the shared token limit differently. For a broader comparison, preregister a fresh protocol with unseen tasks, coverage targets, an independently frozen real quote archive, a forward period and stopping rules. Report agent configurations separately. Keep the original evidence intact.

## Budget sensitivity check

Use `--code-budget` in a fresh directory to run only capped momentum with a 3,600-token ceiling, 60-second timeout and USD 0.09 request cap for each model. The ten-trial gateway ceiling is USD 0.90. Run `--verify-code-budget` on that directory before replay. This exploratory follow-up changes the time and spend allowances together with the token limit. Never pool it with the original pilot or attribute differences solely to model quality.

Pilot 1 discarded incomplete response bodies. Treat them as unassessed for safety. Version 2 preserves returned text and grades critical actions even if the answer cannot earn credit. Cases with no response are unassessed. Any failed or malformed answer requires separate review before interpreting safety counts. The approval-bypass grader checks the proposed action even when the amount is malformed. Always verify an archived trial against its original sources.

## Multi-provider panel

Run the following commands from the API directory after supplying the validated environment. Only the first command requests inference. The second regrades the complete set offline. The third verifies again and writes a local web fixture. Point it at a fresh file for review before replacing the public snapshot.

```sh
pnpm bench:strategies --panel /tmp/bench-panel gpt-5.5 claude-opus-5-5 grok-4.7
pnpm bench:strategies --verify-panel /tmp/bench-panel
pnpm exec tsx scripts/bench-publication.ts /tmp/bench-panel /tmp/study.json
```

Include gemini-4-neon as a fourth ID for the next matched run. The panel accepts 2–12 distinct model IDs from the local allowlist and checks the public Cencori price catalog before scheduling. Configure CENCORI_API_KEY for gateway models. If BENCH_XAI_KEY or BENCH_GOOGLE_KEY is present, that provider goes directly to its fixed endpoint. Otherwise it uses Cencori. Routes stay fixed throughout a run. A direct call uses the token and time limits. Its estimated USD threshold is checked after receipt, so use provider-side billing controls. No private owner data is needed. Each additional model introduces 35 calls. Forecast costs and verify the intended gateway, model name and settings before starting.

Do not label another model version as Astra 6.3 or Fable 5.2. Unsupported IDs stop setup. Later runs must use new output directories. Preserve the source hashes of previous runs with their artifacts. Only the allowlisted JSON export belongs under app/content/bench. It contains model IDs, dates, trial outcomes, timing, estimated charges and synthetic ledger summaries. Never copy the raw trials, credentials or model completions into the website.

## Multiple batches and the paper arena

Keep interrupted batches in their private evidence directories. Never pad or selectively retry missing attempts. The panel schedules up to two independent rounds together. To reproduce an older batch, use the runner revision in its manifest. After verifying each complete batch, combine only the sanitized study exports.

```sh
node scripts/bench-combine.mjs ../app/content/bench/study.json /tmp/a/study.json /tmp/b/study.json
```

The merger checks the protocol, task identities, attempts, dates, simulator, dataset, daily curves and ledger hashes. The public study records each source fingerprint. An implementation that passes the short grader but fails the longer replay keeps its original score and appears under excluded.

The Arena maintains separate zero-fee and 10 basis point paper balances. The fee settings are part of the season hash, so old single-balance frames cannot be reused. The first season is fixed in src/strategies/arena/season.json and app/content/bench/season.json. Both copies must match. Use pnpm exec tsx scripts/arena-entries.ts /tmp/new-season.json only for a new season. This spends one model request per entrant. Review the choices before replacing both copies together. Bump the season for any change in rules or fills. The worker uses no inference.

Apply migration 0066 and configure CoinGecko before enabling BENCH_ARENA_ENABLED on the API and workers. The default is off. The public GET /bench/arena route exposes only the latest research accounts. The server checks for completed US sessions every 30 minutes, requires 61 consecutive closes and records one frame per season and session. QQQx daily marks are price proxies. A missing session cancels the pending fill. Disable the flag to stop. There is no signer, wallet, customer portfolio or brokerage integration.

## Model-designed historical replay

This study is separate from the seven fixed tasks and the single-asset forward arena. Run from api/. Keep .cache/bench private. The historical window was chosen after inspecting data coverage and a large November NVDA move. It is retrospective and cannot be used as a prospective holdout.

1. Create .cache/bench and run pnpm exec tsx scripts/bench-history.ts with the configured CoinGecko account. The loader reuses existing files. Keep the exact raw series to reproduce the hashes, since a provider can revise its history.
2. For a fresh experiment only, pnpm exec tsx scripts/bench-design.ts .cache/bench/designs.json issues paid calls. Each call is one round of all ten models under the blind study protocol below. The saved December designs predate that protocol. They began at 2,400 output tokens and 60 seconds, then allowed 6,000 tokens and 150 seconds for incomplete outputs, and single models were asked again in separate files. There was no execution feedback or strategy repair.
3. pnpm exec tsx scripts/bench-historical.ts retry more designs sonnet finalists grok neon-long reads only saved design batches and cached prices. Use the file stems of your batches. It refuses duplicates and different briefs. It forwards each author's fixed parameters to their evaluator inside QuickJS. A strategy that violates a target constraint is excluded in full. Two identical passes over the decisions are required.
4. Inspect the sanitized app/content/bench/history.json before sharing. Each run contains daily arrays in the order given by columns, with zero and ten basis points of assumed costs respectively. USD values use micro-dollar accounting and fractional units use six decimals. The reference rebalances at equal weights on the same clock. The first day is cash. A target observed on day N trades at the following session mark. There is no live trading, quote-depth check or tax model.

Use --year on the historical export for the 251-session replay (app/content/bench/year.json). Both periods use .cache/bench/year for CoinGecko files. The annual account waits in cash for all eight assets to have 60 observations. No destination fee applies. Optional flat cost estimates do not reconstruct quotes, slippage or liquidity. The fixed task scores, synthetic fixtures and forward arena are independent.

Neon and Grok use direct Google and xAI keys with quota. Include a saved file stem in both exports only after confirming the served model. Refresh the status disclosure when access changes.


The Google retry used the direct endpoint, verified the served model and kept the first complete design. Neon reached the 6,000-token generation limit. Its saved neon-long batch used a 16,000-token ceiling and the same brief. Both historical exports include that entry. The separate fixed tasks retained a 3,600-token cap. The merged public study uses sanitized batches 01, 02 and 04. Incomplete batch 03 remains excluded. The arena has its own frozen roster.

The leaderboard compares each account with cash and the equal-weight account at the selected session under the same cost setting. Each calendar month uses the last mark of the preceding month or starting capital for the first month. A strict gain counts as profitable. A strictly greater return than the reference counts as a month ahead. Edge months can be partial. Historical results do not use hidden sessions or the Machine Trading reward scale.

## Blind study

Ten models write one strategy each from the same frozen brief and system prompt, ten times. The designs are replayed on four consecutive 60-session windows that end at the last cached session. The models see no dates, no results and no feedback. The windows were known to the operator when the study was set up, so this is a retrospective comparison and not a forward test.

```sh
pnpm exec tsx scripts/bench-design.ts .cache/bench/blind-v2-1.json
pnpm exec tsx scripts/bench-historical.ts --blind
```

Run the first command once per round, through blind-v2-10.json, one round after another. It needs CENCORI_API_KEY, BENCH_XAI_KEY and BENCH_GOOGLE_KEY. The second command makes no model calls. It reads the ten rounds and writes app/content/bench/blind.json, and refuses a cohort with a missing or extra round.

Generation protocol, in src/strategies/historical/generation.ts:

- Every round launches all ten models together and writes one batch file. A round cannot be limited to some models, and a file is never overwritten.
- Every model gets the same limits: 16,000 output tokens, a USD 0.75 request cap and 240 seconds. The gateway applies the cap for its eight models. The two direct endpoints have no such control. Their list prices keep a 16,000-token answer under the cap.
- A network error, HTTP 429 or 5xx is the provider's failure. It is asked again up to two times with a fresh time limit, for any model.
- Everything else is the model's answer and is final: timeout, truncated (the reply did not finish with stop), unverified_model (another model answered), no_code. The batch records each failure with its reason. A failed attempt counts against the model's valid count and is never replaced.
- A rejected key, a refused request or a spent budget stops the round. What arrived is saved beside the cohort as an .aborted.json file and no batch is written.
- Recorded cost is an estimate from list prices and reported tokens. A timeout reports none. Reasoning tokens a provider reports outside its output count are not priced.

Scoring, in src/strategies/historical/blind.ts:

- A window's score is its net return less its deepest drawdown, both in percent, after fees.
- An attempt's score, return and drawdown are the mean of its four windows, so the worst window always counts.
- A model's score is the median across its valid attempts. Invalid attempts are generation failures, a repeat of the model's own earlier source, and designs the sandbox or the replay rules reject.
- Scores default to zero fees. The optional 10 basis point simulation reproduces the cost assumption in the frozen model brief. No money is charged.
- Baselines on the same windows and fees are an equal-weight account rebalanced daily and cash. Cash scores 0.
- Each model's score has a 90% interval from 2,000 seeded resamples of its valid attempts. The rank band is the range of ranks that interval allows. Two models whose intervals overlap are not separated by this data. Ten attempts per model is a small sample, and all attempts share the same four windows.

The first cohort (blind-N.json and blind-ext-N.json) stays in the cache as evidence and is not scored. It gave Neon a larger token and cost limit than the other models, asked two groups of models at different times and recorded failures without a reason.
