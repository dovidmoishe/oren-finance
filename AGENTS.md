# AGENTS.md — Oren (project-wide)

This file is the **global agent contract** for the Oren monorepo (`apps/api/`, `apps/web/`, `program/`). Codex, Cursor, and any other coding agent working in this repo **must** follow it.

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
| `apps/api/` | NestJS backend — portfolio, market, execution, intelligence, (news/agent/vault next) |
| `apps/web/` | Next.js web client |
| `apps/admin/` | Vite admin dashboard |
| `apps/mobile/` | Android app (Solana Seeker) |
| `apps/docs/` | Public documentation site (docs.oren.finance) |
| `apps/cli/` | `oren-finance` command-line package |
| `packages/contracts/` | `@oren/contracts`: request and response shapes shared by the API, web and mobile |
| `program/` | Anchor timelock / vault program |
| `infra/` | Deployment, CI and host configuration |
| `docs/` | Shared agent docs including the build board (not `apps/docs/`) |

## Working rules

- Keep Postgres as **app memory only** — Solana is the financial ledger.
- Users think in **stocks**; Oren resolves tokenized variants + Jupiter under the hood.
- Intelligence scores are **deterministic**; LLMs explain, they do not invent indicators.
- Money moves: **propose → prepare → authorize → sign → broadcast**. Authorization is either the user's review and signature for this exact trade, or an explicit, revocable Privy signer grant for bounded quick trades. A delegated trade must be bound to the authenticated user and embedded wallet, allowed asset and route, spend and slippage limits, grant expiry, and an idempotent prepared intent. Enforce these limits server-side immediately before signing; never let an LLM supply a wallet or arbitrary transaction to sign. No signing or broadcast without a valid authorization path.
- Private balance (Gloam on Solana): **the key never leaves the user's browser.**
  - A private account's key is derived from the wallet's signature over one fixed text and held in the private balance Web Worker (`apps/web/workers/`). Never send it, the signature, or anything derived from them to a server, a log, or storage.
  - The page asks a wallet to sign that fixed text and nothing else for this purpose (`signPrivateAccountMessage`), and the worker accepts only its fixed set of requests. Do not add a "sign this message" or "send to this address" request.
  - Adding money is a reviewed approval (`private_add`): the server builds the deposit to the user's linked private account and the user authorizes that exact transaction. The client never supplies a transaction or a destination.
  - Cashing out is user-present only and pays the wallet the account was opened with. The server and the agent cannot spend a private balance.
  - Product copy says what is visible: adding and cashing out are public on Solana.
- Autonomous trading: **the agent is the trader; the user owns the rules.**
  - **Rules first.** The agent turns what the user wants into explicit, versioned rules (assets, entry and exit conditions, market switch, position size, spend and loss limits), and the user approves them before anything runs.
  - **The agent executes.** Under the user's signer grant, it watches the market, prepares and places orders, and manages stops, partial exits and retries without asking for clicks. It skips fills the rules forbid, such as a spread above the cap or a closed market.
  - **Every action is explained.** Each order and each skipped one comes with what happened, which rule triggered it and what would change it next, for example "Sold QQQ: it closed the month below its 200-day average; it buys back after a monthly close above it." Build explanations from recorded rule state and quotes, not from model recall.
  - **Rules decide entries and exits.** The model may propose rule changes for the user to approve and may run as a paper-lab challenger (`apps/api/src/paper`). It earns a say in live decisions only by beating the rules out of sample, with outliers capped and its best month removed.
  - **Strategies are code; limits are data.** A strategy is sandboxed code with a declared params schema: users change params only within its bounds, and it returns target weights plus the checks behind them. Built-ins and agent-written strategies share one contract (`apps/api/src/strategies`), and the same code runs in backtests, on paper and live. Strategies never see wallets, limits or orders; limits stay a declarative document the server enforces. A new version passes the gates in [`docs/strategy-templates.md`](docs/strategy-templates.md) before a user can approve it.
  - **No promised returns.** Product copy describes the rules and their trade-offs, such as a crash switch that lags in strong rallies, and makes no return or performance claims.
- The main checkout stays on `master`. Never check out or switch to another branch there; build every branch in its own worktree under `.worktrees/<name>`.
- Prefer extending existing Nest modules under `apps/api/src/` and types under `apps/api/types/`.
- Do not commit secrets (`.env`). Use `apps/api/.env.example` as the template.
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
- **One source for wire types.** A request or response shape that crosses between the API, web and mobile apps is defined once, in `packages/contracts` (`@oren/contracts`), and each app imports it from there. Never hand-copy one into an app; when an app needs a different shape (a `Date` the JSON carries as a string, fields an older API omits), derive it from the contract and say why. Parsing stays: a zod schema that parses a contract type is pinned to it with a type-level check. The package holds plain TypeScript with no dependencies.
  - **Wiring.** Each app depends on it from its own lockfile: the API with `link:`, web with `file:` (pnpm copies it in; `pnpm install` or any `pnpm run` refreshes the copy), mobile with `file:` (npm links it). Web and mobile compile the source (`transpilePackages`, Metro `watchFolders`); the API's `build` and `start` scripts first compile it to `packages/contracts/dist`, which Node loads at runtime. `apps/api/types/` re-exports the moved modules, so API code keeps its imports.
  - **Deploys.** The API and web images build from the repository root with `apps/*/Dockerfile.dockerignore`, and the preview API image is reused only when both `apps/api` and `packages/contracts` are unchanged. A new contract module needs no deploy change.
- **Config fails at boot.** Read environment variables only through the validated config (`APP_ENV`). Add every new variable to the schema. Feature code never reads `process.env`.
- **Strict TypeScript.** No `any` and no `@ts-ignore`. Each `as` cast and `!` assertion needs a reason the reader can see; otherwise remove it.

### Money and state

- **Amounts are exact.** On-chain amounts are `bigint` base units, converted only through `apps/api/src/common/amount.ts`. Never write `Math.round(x * 10 ** decimals)` or `Number(rawAmount)`. Floats are for display only.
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
- **Structured logs.** In the API, log through the Nest logger with ids as fields. Never log secrets, keys or signed transaction bytes. No `console.*` in `apps/api/src`.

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
- **Every test names the bug it catches.** Before adding one, say what breaking change would make it fail. If nothing would, don't write it. These don't count, and review removes them:
  - A controller or service test that only checks a mock was called with, or returned, what the test set up. Test the parsing, ownership or logic in between, or test the service itself.
  - `toBeDefined()`, "should be created", or "renders" as the whole test, and hand-wired DI tests that don't import the real module.
  - Restating a constant, config default, copy string or Tailwind class. Test what the user sees, or a rule the value must follow.
  - A second test for a branch another test already covers. Extend the existing test instead.
  - Testing Nest, Jest, Vitest or another library.
- **Tests are cheap by default.** CI fails any test file over its budget in [`infra/ci/test-time-budget.json`](infra/ci/test-time-budget.json) (10s unless listed with a reason). Use the smallest fixture that exercises the behaviour, fake timers or an injected `sleep` instead of real waits, and boot a Nest app once per file, not once per test. App tests run in Node; add `// @vitest-environment jsdom` only to files that render or touch the DOM.
- **Lint enforces the basics.** Tests must assert something (`jest/expect-expect` in the API, `requireAssertions` in the app), and `.only`, snapshots and existence-only tests are lint errors. The API also rejects skipped tests.

### Shipping

- **Small, focused PRs.** Aim for under about 1,000 lines of non-test code. Keep refactors and features in separate PRs.
- **Commit subjects** follow `type(scope): message`.
- **No throwaway files.** Don't commit one-off patch scripts or temporary files. Keep operational scripts in `scripts/ops/` with a README entry.
- **Notes stay local.** Rollout plans, runbooks, research and verification logs, benchmark evidence and image prompts go in the untracked root `docs/` folder, not the repo. A README in the repo only explains how to use the code next to it. CI rejects any other document, and any non-asset file in a public web folder (`infra/ci/repo-hygiene.json` lists what is allowed).
- **Operational state lives in the repo.** Feature switches and service lists are declared in versioned config. A workflow that changes production must also update that config.

## House rules that live in the code

These decisions were only written in comments, tests and workflows, and agents have broken them without noticing. Before changing an area, search its comments and tests for "never", "only" and "on purpose". When you find a rule like these, add it here.

### Public links and copy

- **Treat the source repository as private.** No page, blog post, changelog entry or release note links to GitHub (`apps/web/lib/seo.ts` and the source-links test in `apps/web/tests/unit/`). It doesn't matter what GitHub shows the repository as. The one exception is the APK: pages link to `/android`, which redirects to the release download (`apps/web/next.config.ts`).
- **Search and marketing copy avoids:** em dashes, "live", "real-time", "free" or "for free", "no SOL", "trading platform", "guarantee", "seamless", "unlock", and data provider names (Jupiter, Birdeye, CoinGecko, Tokens). Titles are at most 60 characters; descriptions are 120–155 (`apps/web/tests/unit/marketing-metadata.test.tsx`, `seo.test.ts`).
- **Agent trading is "rolling out", with a waitlist.** Public and manifest copy never implies a connected agent trades for you today (`apps/web/tests/unit/manifest.test.ts`).
- **Stock titles name the company and ticker, never the issuer** ("Backpack Securities", "Ondo Tokenized"). A `pre-*` listing is never called a stock, ETF or share (`apps/web/tests/unit/seo.test.ts`).
- **Fees:** mention the platform fee only when it isn't zero, and say Oren covers the Solana network fee. Never say "free", "no SOL needed" or "needs some SOL".
- **$OREN:** show the full mint address, never shortened. Holder access is planned ("before activation"). Never mention buybacks, burns or fee allocation.
- **Fun cards say nothing about results.** X card copy comes from a model reading untrusted posts. It never tells anyone to trade, never mentions prices, returns or Oren, and drops any line with digits, `$`, `%`, links or emoji (`apps/api/src/x-card/x-card.scoring.ts`). Card rarity and Wrapped personas describe style only, never how trades went. Never show real people's faces on the landing page.
- **Agent replies** drop "not financial advice" boilerplate and closing "want me to…" menus, never render raw HTML, and only link http(s) (`apps/web/components/agent/agent-markdown.ts`).

### Words, language and dates

- A run is an **agent**, a strategy version is a **playbook**, and the chat is **Oren**. Old `/app/strategies/*` URLs keep their 308 redirects.
- Marketing pages, the blog, Wrapped, the changelog and `components/seo` are English-only and keep their copy inline. This is the exception to "strings go through `t()`" (`apps/web/eslint.config.mjs`). Public pages never read cookies or headers, because that makes every page dynamic.
- Changelog and release dates use the **Africa/Lagos** calendar day. Admin reports default to Lagos days too.

### Indexing and caching

- Personal and shared pages use `PRIVATE_ROBOTS`: `/app/*`, `/card/*`, `/wrapped/[id]`, settings and connect. Previews disallow everything. Drafts are noindex and never leak their title.
- Each ticker has one indexed page, and the deepest market wins. Internal links never point at a redirect or a noindex page (`apps/web/lib/seo.ts`, `apps/web/lib/seo-related-links.ts`).
- Share-image routes never 404 during `next build`, because the build collects them with ids it doesn't know.
- Card and Wrapped image, scene and video routes accept only their canonical query and redirect anything else, so the CDN copy isn't missed. Private Wrapped scenes (profit, amounts) render only for the signed-in owner and are never cached.

### Privacy

- Nothing analytics-related is stored or sent before consent. Global Privacy Control and Do Not Track count as a refusal. Performance telemetry is an allowlist that never forwards URLs or ids.
- Raw IPs, device ids and fingerprints are HMAC'd for abuse limits only. They are never stored, logged or used for analytics. Paid public routes also keep a provider spend cap (`apps/api/src/abuse/README.md`).
- Model and gateway providers get a stable pseudonymous user id, never an email or name (`apps/api/src/agent-loop/types.ts`). A shared strategy never publishes its owner's authoring transcript.
- Token logos go through Oren's proxy, so viewers never contact a host the token's creator chose (`apps/web/app/wrapped/logo/route.ts`).

### Previews, gating and deploys

- Previews never send real email unless it goes to the fixture recipient, and never fetch SEC EDGAR, because they share the production IP. Bump `WAITLIST_CONSENT_VERSION` whenever the sign-up consent wording changes.
- `/bench` stays hidden unless publication is explicitly on; an error counts as hidden. Mandates are never live. The CLI gets read, prepare and agent access, never execute, and never signs.
- Merges deploy; releases are cut on purpose, and a person edits the draft before publishing it. Every `NEXT_PUBLIC_` build argument in `apps/web/Dockerfile` is also set in `deploy-production.yml` (`infra/ci/routing.test.mjs`). Admin deploys only after the production deploy of the same commit succeeds.
- Preview and deploy decisions run default-branch code, never a PR checkout, and the preview setup token is never exposed to PR builds. The owner-buy kill switch has its own concurrency group and never waits behind a deploy.

## Current focus (update as you go)

See **Active phase** at the top of [`docs/api-build-board.md`](docs/api-build-board.md). As of the last sync: **Phase 16 — Vault UI** is active. **Phase 18 — Agent Technical Analysis** and **Phase 19 — Jupiter Limit Orders** are completed (Trigger V1 propose/sign flow; market quotes auto-refresh on expiry). Root `docs/` stays untracked.

## App-specific notes

- Use Tailwind CSS v4 utilities in JSX for first-party web and docs styling. Reuse Tailwind theme tokens and use responsive, state, and accessibility variants for conditional styles. Do not add CSS Modules, standalone vanilla CSS, or static inline styles. Keep custom CSS in the Tailwind entry points or their imports only when necessary, such as keyframes, browser-specific behavior, and third-party integration overrides. Use inline styles for values computed at runtime when classes cannot represent them.

- Don't put pill-shaped eyebrow labels or badges above headings in page sections, such as a rounded "Timeline in stocks" chip. Let the headline carry the section, and use plain text when a section needs a kicker. Pills are only for things that are real states or controls: a status, a filter, a selected option, a button.

- Use named icons from `lucide-react` for interface icons across the website, including arrows, controls, status indicators, and social links. Use Lucide React instead of Hugeicons for new or updated interface icons. Sidebar icons use the shared `AnimatedIcons` components with `motion/react`, hover and keyboard-focus feedback, and reduced-motion support. Preserve original brand logos, product illustrations and data charts as their own visuals.

- For release notes and changelog publishing, use [the Oren changelog skill](.agents/skills/oren-changelog/SKILL.md). Entries live in `apps/web/content/changelog/`; films follow the existing separately deployed media workflow.

- For product launch films and motion design in the Oren Drip style, use [the Continuous Product Motion skill](.agents/skills/continuous-product-motion/SKILL.md). It includes camera, UI, pacing, audio and delivery guidance plus a bundled visual benchmark.

- For launch films cut from public-domain archive footage (no filming), such as the "Mr. Finchley" film, use [the archive film skill](.agents/skills/archive-film/SKILL.md). Its Oren layer is [oren.md](.agents/skills/archive-film/references/oren.md).

- Before designing, building or reviewing any interface (web, mobile, admin or docs), read [the Oren taste skill](.agents/skills/oren-taste/SKILL.md) and follow its rules: one point per screen, paintings carry the color, big type in few weights, real numbers only, the user's words, each fact once, quiet surfaces, one thing moves. Every pull request that changes UI pastes its taste gate with before and after screenshots at 1440 and 390 wide.

- For social graphics and Codex image prompts in the approved Oren style, use [the brand graphics skill](.agents/skills/brand-graphics/SKILL.md). The style guide is [brand.md](.agents/skills/brand-graphics/brand.md), with the approved example beside it.

- Next.js rules for `apps/web/` may also appear in [`apps/web/AGENTS.md`](apps/web/AGENTS.md). Follow both: root board + app Next guidance.
