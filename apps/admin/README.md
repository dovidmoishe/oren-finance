# Oren Admin

Independent React + TypeScript + Vite admin app, built on PR #87 (`afc015b`). TanStack Router handles routes and TanStack Query handles server state. It uses the product palette and type of the web app: warm paper and ink in light, neutral black in dark, lilac as the one accent, Onest for words and Geist for figures. A floating sidebar holds three flat groups. **Insights**: Overview (trading volume, trades, chats and pageviews against the same number of days before, daily pageviews and visitors, the agent setup funnel, sources, countries and the latest agent trades), Traffic and Growth (funnel, return rates, campaigns and X cards). **Operations**: Trading, Agents, AI usage and Waitlist. **Settings**: Team, Audit log, How we count and Password. The old addresses (`/funnel`, `/users`, `/trades`, `/coverage`, `/accounts` and so on) redirect to the page that replaced them. Dated pages share one range in their header: the 7, 14, 30 and 90 day presets above a custom range, then a WAT or UTC switch. A new range keeps the last report on screen, dimmed, until it loads. The appearance switch at the bottom of the sidebar follows your system by default and saves your choice on this browser.

Country flags are emoji drawn with the Twemoji Country Flags font from `country-flag-emoji-polyfill`, bundled with the app (Windows has no flag emoji). The flags are Twemoji graphics under CC BY 4.0, credited in the Countries panel.

Sources show a brand logo for common sites (X, Google, Gmail, YouTube, Telegram, GitHub, Reddit, Hacker News and others), Oren’s mark for its own sites, and an initial for the rest. The logos are bundled in `src/brand-icons.ts`, generated from simple-icons 16.37.0. Nothing is fetched, so no favicon service learns which sites send visits and the CSP stays closed to third parties.

## Local development

Use Node 22.12+ and the pinned pnpm version.

```powershell
cd apps/admin
pnpm install --frozen-lockfile
# Run the Nest API on port 3001 with DEPLOYMENT_ENV=development.
$env:ADMIN_API_TARGET='http://127.0.0.1:3001'
pnpm dev
```

Open `http://127.0.0.1:3070`. All browser API calls use `/api/admin` on the same origin. The Vite proxy forwards only that prefix. No browser bearer, Privy login, localStorage token, or build-time secret is used. Bootstrap a real local admin offline with `node dist/src/admin/reporting/growth-cli.js admin bootstrap --manual --email you@example.com` (add `--apply` to print a one-time temporary password); there is no default account or public signup.

For the first master to also read reports and operational screens, explicitly add `--permissions reports.read,dashboard.access` to the offline **bootstrap** command. Omitting it preserves #87's management-only master. The flag rejects unknown permissions, creates the account and permission rows in one transaction, and does not apply to recovery. Nothing in this app grants those permissions automatically.

For a **disposable visual fixture**, start these in two terminals:

```powershell
cd apps/admin
node tests/fixture-server.mjs --local-fixture
```

```powershell
cd apps/admin
$env:ADMIN_API_TARGET='http://127.0.0.1:3072'
pnpm dev
```

Fixture sign-in: `admin@example.test` / `local-preview-only`. Both servers bind to loopback. The workspace displays **LOCAL FIXTURE / Sample data**. Invitations, resets and revocations affect only sample memory. The fixture is excluded from the Docker image and is never imported into the app. It does not validate production credentials or execute trades.

## Screens and access

- Overview, traffic chart/daily observations/CSV, activation funnel with grouping, research return windows, campaign comparisons, and data definitions/collection coverage require `reports.read`.
- Connected accounts, OAuth connections/scopes and agent trade intents require `dashboard.access`. Operational tables are paginated at 25 records. Counts labelled “not revoked” do not establish token expiry. The accounts list contains accounts with MCP connections, not the entire Privy directory. Trade rows are agent intents, not every browser execution or the financial ledger.
- Team invitations, temporary-password replacement, revocation and audit history require an active master admin. Neither `isMaster` nor `dashboard.access` implicitly grants `reports.read`.
- Every admin can change their own password. First-time password replacement gates the workspace. Password changes invalidate sessions and require sign-in again.

## API additions

- `GET /api/admin/auth/session`: restores safe account metadata and a deterministic session-bound CSRF token. No password/session hashes are returned. Earlier sessions with randomly generated CSRF tokens require sign-in again. Tokens remain in memory, session IDs in HttpOnly cookies.
- `GET /api/admin/dashboard/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&timezone=Africa/Lagos` requires a browser session with `reports.read`. It returns four totals without message content or account identifiers.
- `GET /api/admin/dashboard/users?page=1`
- `GET /api/admin/dashboard/connections?page=1`
- `GET /api/admin/dashboard/trades?page=1`
- `GET /api/admin/dashboard/usage?from=YYYY-MM-DD&to=YYYY-MM-DD&timezone=Africa/Lagos&page=1` requires `dashboard.access`. Model tokens and cost per account, then per model, for agent runs (chat and strategies) started in those days. Cost is priced from list prices; a run with no known cost makes its group's cost unknown, never zero.
- `GET /api/admin/dashboard/audit?page=1` (master only)

These routes require the admin marker header and a live admin cookie. Machine reporting credentials do not authorize operational routes. All admin auth/operational responses use `Cache-Control: no-store`. The operational repository explicitly selects safe fields; it does not return OAuth payloads, signing material or transaction bodies. Existing report authorization remains unchanged.

The UI keeps unknown values separate from zero, gaps separate from observed days, daily uniques separate from lifetime counts, and MCP stock context separate from research activation. Traffic can use UTC or Lagos days; funnel/comparison/retention use UTC. Retention follows accounts for 7 or 30 days after their first research in the selected period. External syncs remain unconnected and historical imports remain offline.

## Checks

```powershell
pnpm test
pnpm build
```

`build` runs TypeScript then produces `dist/`. `.github/workflows/admin.yml` validates admin-only changes independently. API changes remain covered by existing API CI. The existing main web CI may still run for an admin-only PR; consolidating repository-wide path filters belongs to the CI rollout, not this app.

New HTTP authorization/lifecycle coverage lives in `apps/api/src/admin/dashboard/dashboard-access.spec.ts`. It uses an isolated Nest test app. With MCP_TEST_POSTGRES_URL set to the disposable local oren_mcp_test database, admin.integration.spec.ts also exercises migrations, concurrent login, report reads, and daily rollups against PostgreSQL.

## Independent container

Build from the repository root so Docker can include the shared icons.

```powershell
docker build -f apps/admin/Dockerfile -t oren-admin:local .
```

The runtime is static Caddy on port 8080, with `ADMIN_API_UPSTREAM` defaulting to the pinned production API container name `oren-api-1:3000`. Put it on the appropriate API network and publish it through the existing TLS edge on the chosen admin host. The runtime proxies only `/api/admin/*`; other `/api/*` paths return 404. SPA routes fall back to `index.html`; hashed assets are immutable and HTML revalidates. CSP blocks third-party scripts and framing.

## Deployment

Production deploys itself. `.github/workflows/deploy-admin.yml` runs on every master change to `apps/admin/`, the shared icons or `infra/admin/`:

1. **Build.** Runs the dashboard tests and `infra/admin` tests, builds `ghcr.io/<owner>/oren-admin:<sha>`, checks the real container (page, headers, cached assets, SPA routes, `/api/*` 404), validates `compose.yml` and the edge route against the production Caddyfile, then publishes the image.
2. **Gate.** Waits for the production release of the same commit (`deploy-production.yml`) to succeed, so the dashboard never ships ahead of the API it calls.
3. **Deploy.** Shares the `production-deploy` queue with the other releases. `infra/admin/deploy.sh` activates the digest-pinned image as `oren-admin-web` (Compose project `oren-admin-release`) on `oren_oren` (files in `/opt/oren/admin-release`) and checks that the dashboard serves its page and reaches the API. It then points `/opt/oren/preview/sites/production-admin.caddy` at the new container and confirms that `https://admin.oren.finance` serves this release through Caddy. Any failure restores the previous route and release. The workflow then verifies the public page and API proxy again.

The first automated release replaces the hand-run dashboard, `oren-admin-dashboard` in Compose project `oren-admin`. It never reuses that name, and it refuses to touch any container under its own name that it did not create. The hand-run container keeps serving until the new release passes the edge check. It is then stopped, with its restart policy set to `no`, and never removed. `docker start <name>` brings it back if needed.

Roll back by running the workflow on master with a previously published full SHA.
