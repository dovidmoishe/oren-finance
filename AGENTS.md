# AGENTS.md — Oren (project-wide)

This file is the **global agent contract** for the Oren monorepo (`api/`, `app/`, `program/`). Codex, Cursor, and any other coding agent working in this repo **must** follow it.

## Always read first

1. **Build board (source of truth for progress):** [`docs/api-build-board.md`](docs/api-build-board.md)
2. **Visual board (open in browser):** [`docs/api-build-board.html`](docs/api-build-board.html)
3. Product intent: [`prd.md`](prd.md) (local; may be gitignored — use if present)

Do **not** treat the Cursor-only canvas under `~/.cursor/projects/.../canvases/` as the shared source of truth. Prefer the files in `docs/` so every agent sees the same status.

## Mandatory board hygiene

Whenever you finish a meaningful chunk of work (phase task, endpoint, module):

1. Update task statuses in [`docs/api-build-board.md`](docs/api-build-board.md) (`pending` → `in_progress` → `completed`).
2. Mark shipped endpoints in the Endpoints checklist in that file.
3. Refresh the **Status / Notes** section (what landed, what’s next, blockers).
4. Mirror the same status into [`docs/api-build-board.html`](docs/api-build-board.html) so the HTML view stays accurate.
5. If a Cursor canvas exists for this board, update it too when practical — but **never skip the `docs/` files**.

Do not leave completed work marked `pending` on the board.

## Repo layout

| Path | Role |
|------|------|
| `api/` | NestJS backend — portfolio, market, execution, intelligence, (news/agent/vault next) |
| `app/` | Next.js web client |
| `program/` | Anchor timelock / vault program |
| `docs/` | Shared agent docs including the build board |

## Working rules

- Keep Postgres as **app memory only** — Solana is the financial ledger.
- Users think in **stocks**; Oren resolves tokenized variants + Jupiter under the hood.
- Intelligence scores are **deterministic**; LLMs explain, they do not invent indicators.
- Money moves: **propose → prepare → authorize → sign → broadcast**. Authorization is either the user's review and signature for this exact trade, or an explicit, revocable Privy signer grant for bounded quick trades. A delegated trade must be bound to the authenticated user and embedded wallet, allowed asset and route, spend and slippage limits, grant expiry, and an idempotent prepared intent. Enforce these limits server-side immediately before signing; never let an LLM supply a wallet or arbitrary transaction to sign. No signing or broadcast without a valid authorization path.
- Private balance (Gloam on Solana): **the key never leaves the user's browser.**
  - A private account's key is derived from the wallet's signature over one fixed text and held in the private balance Web Worker (`app/workers/`). Never send it, the signature, or anything derived from them to a server, a log, or storage.
  - The page asks a wallet to sign that fixed text and nothing else for this purpose (`signPrivateAccountMessage`), and the worker accepts only its fixed set of requests. Do not add a "sign this message" or "send to this address" request.
  - Adding money is a reviewed approval (`private_add`): the server builds the deposit to the user's linked private account and the user authorizes that exact transaction. The client never supplies a transaction or a destination.
  - Cashing out is user-present only and pays the wallet the account was opened with. The server and the agent cannot spend a private balance.
  - Product copy says what is visible: adding and cashing out are public on Solana.
- Prefer extending existing Nest modules under `api/src/` and types under `api/types/`.
- Do not commit secrets (`.env`). Use `api/.env.example` as the template.
- Do not commit `node_modules/`, `dist/`, `target/`, or `.env`.

## Engineering standards

Write code a reviewer can trust without working it out again. These rules came out of the December 2026 codebase review. Follow them in new code, and bring old code up to them when you touch it. If a rule blocks you, say why in the PR rather than working around it quietly.

### Structure

- **One job per unit.** When a file passes about 400 lines or a function about 60, split it by responsibility before adding more. A class with more than about 8 injected dependencies is doing several jobs.
- **Registries, not switches.** Agent tools, MCP tools and artifact cards are one file each, registered in a map or under an injection token. Adding one never means editing a long `switch`.
- **HTTP lives in Nest controllers.** No raw Express routes in `main.ts`. A controller parses the input, calls one service method and returns its result.
- **Database access goes through repositories.** Only a module's repository imports the drizzle schema to query. Services, controllers and workers call the repository.
- **Pure logic stays pure.** Math, ranking, rule checks and quote matching are plain functions with no I/O, so they can be tested without mocks.
- **Reuse before you write.** Search for an existing helper first: amount math, the Solana connection, the Jupiter client, formatters, `StockLogo`, the API client. Extend it rather than writing a second one.
- **One pattern per concern.** Background jobs, config, logging and data fetching each have a single house pattern. Use it, even when a quicker one-off would work.

### Boundaries and types

- **Parse, don't validate.** Every request body has a DTO or zod schema; `@Body() body: unknown` is not allowed. The web app parses API responses before trusting them; don't add new `as T` casts on network data.
- **One source for wire types.** Request and response shapes should have one definition that the API and the web app share. A shared contracts package is planned; until it lands, don't add new hand-copied types between `api/` and `app/`.
- **Config fails at boot.** Read environment variables only through the validated config (`APP_ENV`). Add every new variable to the schema. Feature code never reads `process.env`.
- **Strict TypeScript.** No `any` and no `@ts-ignore`. Each `as` cast and `!` assertion needs a reason the reader can see; otherwise remove it.

### Money and state

- **Amounts are exact.** On-chain amounts are `bigint` base units, converted only through `api/src/common/amount.ts`. Never write `Math.round(x * 10 ** decimals)` or `Number(rawAmount)`. Floats are for display only.
- **The server owns money values.** The UI shows the minimum received, fees and slippage the server calculated. It never works them out again.
- **Unknown is not zero.** A missing or failed amount shows as "—", never as `$0.00`.
- **State changes are explicit transitions.** Statuses are database-constrained values, and they change only through the module's transition helper. That helper updates a row only if its current state is one of the allowed sources.
- **Every waiting state has a way out.** For each non-final state (`signing`, `pending`, `executing`), something moves it on: a reconciler, an expiry or a retry. Write the recovery path in the same change as the happy path.
- **Check, then act, atomically.** A check that guards a money action (grant still active, budget left, intent unused) goes in the same conditional update or transaction as the claim it protects.

### Auth

- **Authenticated by default.** A global guard protects every route. A public route opts out with `@Public()` and a comment explaining why.
- **Ownership comes from the session.** Look resources up by the authenticated user or wallet. Never trust a wallet, user id or transaction sent in the request.

### Errors and logs

- **No silent catch.** Every `catch` either rethrows a typed error, returns a documented fallback, or logs with context.
- **Typed errors.** Each distinct failure is its own error class. Alerts and logs keep the class name and a sanitized message, so one failure never hides another.
- **Structured logs.** In the API, log through the Nest logger with ids as fields. Never log secrets, keys or signed transaction bytes. No `console.*` in `api/src`.

### Web app

- **Server state goes through TanStack Query.** Zustand holds only UI state: open panels, drafts, recent items. Don't hand-roll caches, request-id guards or fetch-in-`useEffect`.
- **Components render, hooks decide.** Validation, quote matching and state machines live in hooks or pure functions. View components take props and render.
- **One way to reach the API.** Every call goes through the `services/` API client. No raw `fetch` to the API from components.
- **Shared formatting and copy.** Numbers, currency and dates go through the shared formatters. User-facing strings go through `t()`.
- **Don't silence hooks lint.** Fix the dependency list rather than disabling `react-hooks/exhaustive-deps`.

### Tests

- **Test behaviour, not structure.** Web components are tested with Vitest and Testing Library by what the user sees and does. API tests use real modules, and fake only the network edges.
- **Every bug fix adds a test that fails without it.** Money paths and state transitions also need tests for failure, retry and concurrent calls.
- **CI covers everything that ships.** The program, the API, the web app and admin are all linted, type-checked, tested and built in CI. Run the same checks locally before opening a PR.

### Shipping

- **Small, focused PRs.** Aim for under about 1,000 lines of non-test code. Keep refactors and features in separate PRs.
- **Commit subjects** follow `type(scope): message`.
- **No throwaway files.** Don't commit one-off patch scripts or temporary files. Keep operational scripts in `scripts/ops/` with a README entry.
- **Operational state lives in the repo.** Feature switches and service lists are declared in versioned config. A workflow that changes production must also update that config.

## Current focus (update as you go)

See **Active phase** at the top of [`docs/api-build-board.md`](docs/api-build-board.md). As of the last sync: **Phase 16 — Vault UI** is active. **Phase 18 — Agent Technical Analysis** and **Phase 19 — Jupiter Limit Orders** are completed (Trigger V1 propose/sign flow; market quotes auto-refresh on expiry). Growth reporting for this checkout is documented in [`infra/growth/architecture.md`](infra/growth/architecture.md). Root `docs/` stays untracked.

## App-specific notes

- Use Tailwind CSS v4 utilities in JSX for first-party web and docs styling. Reuse Tailwind theme tokens and use responsive, state, and accessibility variants for conditional styles. Do not add CSS Modules, standalone vanilla CSS, or static inline styles. Keep custom CSS in the Tailwind entry points or their imports only when necessary, such as keyframes, browser-specific behavior, and third-party integration overrides. Use inline styles for values computed at runtime when classes cannot represent them.

- Use named icons from `lucide-react` for interface icons across the website, including arrows, controls, status indicators, and social links. Use Lucide React instead of Hugeicons for new or updated interface icons. Sidebar icons use the shared `AnimatedIcons` components with `motion/react`, hover and keyboard-focus feedback, and reduced-motion support. Preserve original brand logos, product illustrations and data charts as their own visuals.

- For release notes and changelog publishing, use [the Oren changelog skill](.agents/skills/oren-changelog/SKILL.md). Entries live in `app/content/changelog/`; films follow the existing separately deployed media workflow.

- For product launch films and motion design in the Oren Drip style, use [the Continuous Product Motion skill](.agents/skills/continuous-product-motion/SKILL.md). It includes camera, UI, pacing, audio and delivery guidance plus a bundled visual benchmark.

- For social graphics and Codex image prompts in the approved Oren style, use [the brand graphics skill](.agents/skills/brand-graphics/SKILL.md). The style guide is [brand.md](.agents/skills/brand-graphics/brand.md), with the approved example beside it.

- Next.js rules for `app/` may also appear in [`app/AGENTS.md`](app/AGENTS.md). Follow both: root board + app Next guidance.
