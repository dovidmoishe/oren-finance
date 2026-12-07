# API scripts

Run every script from `api/`. Scripts that read configuration load `api/.env`.

## Tests run by CI

| Script | Run with | What it checks |
|--------|----------|----------------|
| `test-approval-crypto.mjs` | `pnpm run test:approval:crypto` | External approval signatures cover the exact stored transaction, through the real Privy SDK |
| `test-native-ata-sponsorship.mjs` | `pnpm run test:approval:crypto` | Native gas sponsorship keeps captured Jupiter routes and rewrites only the ATA rent payer (see `infra/signer-gate/gas-sponsorship.md`) |
| `test-signer-gate-lifecycle.mjs` | `pnpm run test:mcp:gate` | Signer gate timeouts, rejections and persist-before-broadcast ordering |
| `test-signer-gate-roles.mjs` | CI, after the restricted roles are applied | The signer gate's restricted Postgres role (see `infra/signer-gate/README.md`) |
| `test-mcp-oauth-registration.mjs` | `pnpm run test:mcp:registration` | MCP OAuth dynamic client registration |

## Manual live checks

These call real third-party services. Run them by hand; CI does not.

| Script | Run with | What it checks |
|--------|----------|----------------|
| `bitget-live-smoke.mjs` | `pnpm run test:bitget:live` | Bitget public market endpoints respond in the expected shape |
| `bitget-agent-live-smoke.mjs` | `pnpm run test:bitget:agent-live` | The agent's Bitget tools against the built app (`pnpm build` first) |

## Paper lab research and backtests

Command-line tools for the paper lab (`src/paper`) and strategy templates (`src/strategies`). They run outside Nest, read their own flags and environment, and never sign or move money. See `src/paper/README.md` for flags and outputs.

| Script | Run with | What it does |
|--------|----------|--------------|
| `paper-backtest.ts` | `pnpm run paper:backtest` | Daily OHLC replay of one paper strategy |
| `paper-market-backtest.ts` | `pnpm run paper:backtest:market` | Market-wide replay of the hourly swing trader with the live cohort's rules and costs; `--long-history` caches Tiingo history the strategy scripts read |
| `strategy-gates.ts` | `npx ts-node --transpile-only scripts/strategy-gates.ts` | Runs the strategy gates on a source file or built-in against cached history |
| `strategy-parity.ts` | `npx ts-node scripts/strategy-parity.ts` | Checks the sandboxed market switch matches the backtest engine's trades and equity |
| `strategy-draft.ts` | `npx ts-node --transpile-only scripts/strategy-draft.ts` | A model writes a strategy from a thesis until it passes the gates |
| `strategy-agent.ts` | `npx ts-node --transpile-only scripts/strategy-agent.ts` | The same on Oren's agent loop through Cencori; `--save` stores passing versions |
| `agent-smoke.ts` | `npx ts-node --transpile-only scripts/agent-smoke.ts` | Live smoke test of the agent loop through Cencori (calls paid models) |

`strategy-data.ts` and the `strategy-theses*.json` files are inputs these scripts share.

## Operations (`ops/`)

Signer policy tooling. Both write to `api/.proof/`, which git ignores.

| Script | What it does |
|--------|--------------|
| `ops/inspect-onchain-idl.mjs` | Reads the Jupiter program's on-chain IDL. With `PROOF_WRITE_CANDIDATE=true` it saves the shared-route IDL for the policy builder. |
| `ops/build-proof-policy.mjs` | Builds a Privy signer policy for one side, stock and wallet from that IDL. Set `PROOF_SIDE`, `PROOF_STOCK_MINT`, `PROOF_WALLET_ADDRESS` and `PROOF_MAX_INPUT_RAW`. The field order it emits is what `src/signer-gate/policy-semantics.cjs` fingerprints. |

Add new operational scripts under `ops/` with an entry here. Don't commit one-off scripts.
