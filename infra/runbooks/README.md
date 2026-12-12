# Production runbooks

Most production state ships through `deploy-production.yml`: images, `deploy.yml`,
`Caddyfile`, `infra/`, and which optional Compose profiles run
(`infra/production/services.env`). A handful of one-off workflows change state
on the VPS that is **not** in the repository: secret-bearing env files under
`/opt/oren` and database roles. This page lists each one, what it changes, how
to check it and how to undo it.

All of them run in the `production` environment, SSH to the VPS with the
pinned host key, copy one script from `master` and run it from `/opt/oren`.
Every script that edits an env file first writes a timestamped copy to
`/opt/oren/backups/`.

## What lives where

| State | Where | Changed by |
|---|---|---|
| Which Compose profiles run | `infra/production/services.env` (repo) | PR + deploy |
| `delegated-trades` profile when set to `host` | presence of `/opt/oren/.env.signer-gate` | bootstrap-signer-gate |
| API feature flags (`MCP_DELEGATED_*`, `MCP_OAUTH_ENABLED`) | `/opt/oren/.env.api`, `/opt/oren/.env` | enable-owner-buy, kill-owner-buy, enable-mcp-oauth |
| Signer gate flags (`SIGNER_GATE_*_ENABLED`) | `/opt/oren/.env.signer-gate` | enable-owner-buy, kill-owner-buy |
| Restricted Postgres roles | database | provision-signer-gate-roles |
| Deploy/kill serialization | `/opt/oren/.compose.lock` (flock) | deploy-production, kill-owner-buy |
| Daily image cleanup timer | `/etc/systemd/system/oren-image-cleanup.{service,timer}` | `scripts/ops/install-image-cleanup.sh` (bootstrap, or once by hand) |
| Hourly strategy history timer | `/etc/systemd/system/oren-strategy-history.{service,timer}` | `scripts/ops/install-strategy-history.sh` (bootstrap, or once by hand) |
| Strategy price history and its index | `/opt/oren/strategy-history/` | `oren-strategy-history.timer` |
| Tiingo token | `/opt/oren/secrets/tiingo-token` (root, 600) | by hand |
| Database signing halt (`signing_controls`) | database | kill-owner-buy (halt), enable-owner-buy (resume), by hand |

Secrets never go in the repo, so the flags inside those env files stay host
state. To see the live values without printing secrets:

```bash
cd /opt/oren
grep -E '^(MCP_DELEGATED_[A-Z_]+|MCP_OAUTH_ENABLED)=' .env .env.api
grep -E '^SIGNER_GATE_[A-Z_]*ENABLED=' .env.signer-gate
bash infra/production/compose-profiles.sh   # profiles the next deploy will run
docker compose --env-file .env --env-file .release.env -f deploy.yml ps
```

## Kill switch: `kill-owner-buy.yml`

**Use when** delegated (agent-signed) trading must stop now.

- Trigger: Actions → *Kill delegated buy trial* → type `kill-owner-buy`, or
  push a tag `signer-gate-kill-<anything>`.
- Runs in its own concurrency group (`signer-gate-kill`, queued, never
  cancelled), so it does not wait behind a deploy.
- Changes: stops `signer-gate` immediately; sets the database signing halt
  (`signing_controls.delegated_signing_halted`); then waits (up to 10 minutes) for
  `/opt/oren/.compose.lock` so an in-flight deploy cannot restart signing with
  old settings; sets `MCP_DELEGATED_TRADES/BUYS/SELLS_ENABLED=false` in
  `.env.api` and `SIGNER_GATE_ENABLED/BUYS/SELLS_ENABLED=false` in
  `.env.signer-gate`; restarts `api` and the (now disabled) `signer-gate`.
- Verify: the script itself checks that the API reports delegated trades off
  and the gate's `/health` reports `signingEnabled: false` and
  `signingHalted: true`. The run fails otherwise.
- Still to do by hand: revoke the Privy signer grant in the browser. The kill
  stops Oren from signing; the revocation removes the permission.
- Undo: run *enable-owner-buy* again (it re-verifies everything first).
- If GitHub itself is unavailable, SSH to the VPS and run
  `bash /opt/oren/infra/signer-gate/kill-owner-buy.sh`. As a last resort,
  `docker stop oren-signer-gate-1` stops all delegated signing.

### Halting signing without a restart

The signer gate reads `signing_controls` immediately before every signature,
challenge and rebroadcast, and the API refuses to co-sign while it is set, so
this stops delegated signing on the next request with no deploy and no
restart. Only the admin database role can change it; the API and gate roles
can only read it. A missing row counts as halted.

```bash
cd /opt/oren
compose=(docker compose --env-file .env --env-file .release.env -f deploy.yml)
"${compose[@]}" run --rm --no-deps -T api-migrate node lib/db/signing-control.mjs halt "<reason>"
"${compose[@]}" run --rm --no-deps -T api-migrate node lib/db/signing-control.mjs status
# Resume (enable-owner-buy also does this after its checks pass):
"${compose[@]}" run --rm --no-deps -T api-migrate node lib/db/signing-control.mjs resume
```

Executions already on chain still settle while halted; reconcile only reads
the chain and never signs.

The production environment's protection rules apply to this workflow too. If
the environment requires reviewers, a kill waits for one; keep at least two
people able to approve, or give the kill its own environment without a wait.

## `bootstrap-signer-gate.yml`

- Trigger: confirm `bootstrap-signer-gate`, or tag `signer-gate-bootstrap-*`.
- Needs: `.env.api`, `.env.signer-gate.pending` (from
  provision-signer-gate-roles), no `.env.signer-gate` yet.
- Changes: generates gate keys under `/opt/oren/.signer-gate-bootstrap/`,
  adds the gate's API token and admin URL to `.env.api`, creates
  `.env.signer-gate` with signing **off**, deletes `.env.signer-gate.pending`,
  starts `signer-gate`. Creating `.env.signer-gate` turns on the
  `delegated-trades` profile for every later deploy (`services.env` sets it to
  `host`).
- Verify: `docker compose ... ps signer-gate` is healthy and
  `curl` from the API container to `http://signer-gate:3001/health` shows
  `signingEnabled: false`.
- Undo: the script restores `.env.api` and removes `.env.signer-gate` on
  failure. To undo a success, stop `signer-gate`, restore the newest
  `backups/oren-pre-signer-gate-*.env.api` to `.env.api`, move
  `.env.signer-gate` aside and restart `api`.

## `provision-signer-gate-roles.yml`

- Trigger: confirm `provision-signer-gate-roles`, or tag `signer-gate-roles-*`.
- Needs: none of `.env.api`, `.env.signer-gate`, `.env.signer-gate.pending`
  exist yet, and the API still uses the admin database role.
- Changes: creates the restricted roles `oren_api_runtime` and
  `oren_signer_gate` from `infra/signer-gate/roles.sql` with new random
  passwords; creates `.env.api` with the API's restricted `POSTGRES_URL` (it
  overrides the admin URL in `.env`) and `MCP_DELEGATED_TRADES_ENABLED=false`;
  creates `.env.signer-gate.pending` with the gate's database URL; restarts
  `api`.
- Verify: `api` is healthy and connects as `oren_api_runtime`; `\du` as the
  admin lists both roles with only the grants in `roles.sql`.
- Undo: on failure the script deletes both new files and restarts `api` on
  the admin URL. To undo a success, do the same by hand. The roles stay in the
  database and are inert once nothing holds their passwords.

## `enable-owner-buy.yml`

- Trigger: confirm `enable-owner-buy`, or tag `signer-gate-owner-buy-*`.
  Requires the expected release to be running and every flag currently off.
- Changes: backs up both env files; turns on delegated **buys** only
  (`MCP_DELEGATED_TRADES_ENABLED`, `MCP_DELEGATED_BUYS_ENABLED`,
  `SIGNER_GATE_ENABLED`, `SIGNER_GATE_BUYS_ENABLED`); restarts `signer-gate`
  and `api`; runs `verify-owner-buy.mjs` against the proof wallet.
- Verify: the run's verification step; the grep above shows sells still off.
- Undo: the kill switch. The script also restores the backups itself if any
  step fails.

## `enable-mcp-oauth.yml`

- Trigger: confirm `enable-mcp-oauth` (manual only).
- Needs: the expected release running, OAuth not configured yet, and
  `DOMAIN=oren.finance` / `API_DOMAIN=api.oren.finance` in `.env`.
- Changes: generates an RS256 signing key (JWKS), a storage key and cookie
  keys inside the release image, appends them with `MCP_OAUTH_ENABLED=true`,
  the issuer and the app origin to `/opt/oren/.env` (backup in
  `backups/oren-pre-mcp-oauth-*.env`), restarts `api`, then checks client
  registration.
- Verify: `GET https://api.oren.finance/.well-known/oauth-authorization-server`
  answers; the run's registration check passes.
- Undo: restore the backup to `.env` and
  `docker compose ... up -d --no-deps api`. Existing OAuth tokens stop
  validating once the key is gone.

## `diagnose-signer-gate.yml`

- Trigger: tag `signer-gate-diagnose-*`.
- Read-only: prints sanitized grant and gate state for the proof wallet. No
  env files or services change.

## Image cleanup: `scripts/ops/cleanup-images.sh`

**Why:** every release and PR preview pulls new `oren-app`, `oren-api`,
`oren-admin` and `oren-docs` images. Nothing removed them, and in December 2026
about 175 GB of old tags filled the disk to 97%.

- Runs as the last step of `deploy-production.yml` (*Remove old images*), after
  the release is verified and recorded. The step has `continue-on-error`, and the
  script always exits 0, so it never fails a deploy.
- Runs daily from `oren-image-cleanup.timer` (as root, randomized by up to an
  hour, catches up after downtime), so preview images do not pile up between
  deploys. `infra/vps-bootstrap.sh` installs the timer on new hosts.
- Keeps, per repository: the newest `KEEP_TAGS` images (default 5); any image a
  container uses, running or stopped, including previews; images named by the
  newest `KEEP_RELEASES` records in `/opt/oren/releases/` (default 3) and by the
  current production, admin and docs release files, so a rollback needs no pull;
  and anything pulled in the last `GRACE_MINUTES` (default 120), so a deploy
  between `pull` and `up` keeps its image. If containers cannot be listed it
  removes nothing.
- Removes the rest with `docker image rm` (never `--force`), then prunes
  dangling images, build cache older than 7 days, and the journal to 500 MB
  (root only; the deploy user skips it). Other images are only removed when
  dangling. It never touches volumes, containers or services.
- Logs each removed image and `df /` before and after. A lock
  (`/opt/oren/.cleanup-images.lock`) stops two runs overlapping.

```bash
# Install the timer on a host bootstrapped before it existed (once, as root):
sudo bash /opt/oren/scripts/ops/install-image-cleanup.sh
# What would go, without removing anything:
DRY_RUN=1 bash /opt/oren/scripts/ops/cleanup-images.sh
# Last runs and the next one:
journalctl -u oren-image-cleanup.service -n 50
systemctl list-timers oren-image-cleanup.timer
```

Undo: `sudo systemctl disable --now oren-image-cleanup.timer` stops the daily
run. A removed image comes back with `docker pull` from GHCR.

## Strategy price history

Strategy drafts are tested on years of daily prices. Live prices, two-week
tests and paper runs use CoinGecko and tokens data; only these history checks
use Tiingo's split-adjusted daily closes.

- `oren-strategy-history.timer` runs `scripts/ops/refresh-strategy-history.sh`
  every hour. It runs the production API image with no app secrets, mounting
  only `/opt/oren/strategy-history` and the token file, and lists the stocks
  from `https://api.oren.finance/api/stocks`.
- Each run fetches at most `MAX_REQUESTS` (default 40) tickers: the benchmarks
  (QQQ, SPY, sector ETFs) first, then never-fetched stocks by liquidity, then
  files older than `MAX_AGE_DAYS` (default 7). That stays under Tiingo's 50
  requests an hour and 1,000 a day. It stops at a rate limit and resumes next
  hour.
- Tickers Tiingo has no history for, such as private companies, are listed in
  `missing.json` and asked again after 30 days.
- `universe.json` indexes each saved ticker's name, liquidity and span. The
  agent's `listStrategyAssets` tool reads it; the API mounts the directory
  read-only.

```bash
# Install the timer (once, as root):
sudo bash /opt/oren/scripts/ops/install-strategy-history.sh
# Run now:
sudo systemctl start oren-strategy-history.service
journalctl -u oren-strategy-history.service -n 50
```

Undo: `sudo systemctl disable --now oren-strategy-history.timer` stops the
refresh; the files already saved stay and drafting keeps using them.

## Adding a new operational change

Prefer a change that ships through the deploy: a new line in
`infra/production/services.env`, a `deploy.yml` change, or a migration. Use a
one-off workflow only for secrets or a step that must happen exactly once,
and then:

1. Put the script in `infra/` and syntax-check it in `ci.yml`.
2. Back up every file it edits to `/opt/oren/backups/` and restore on error.
3. Make it verify its own result and fail loudly.
4. Add a section here: trigger, state changed, how to verify, how to undo.
