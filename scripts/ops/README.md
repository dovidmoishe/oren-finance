# Operational scripts

Scripts that operate a running host. The production deploy copies this
directory to the VPS with `infra/` (`deploy-production.yml`, *Copy release
configuration*), so each script here is at `/opt/oren/scripts/ops/` after a
deploy. Host config the scripts install (systemd units, env files) stays in
`infra/`. Why each script exists and how to undo it is in
[`infra/runbooks/README.md`](../../infra/runbooks/README.md).

## `cleanup-images.sh`

Removes old Oren release and preview images, build cache older than 7 days and
journal entries over 500 MB. It keeps the newest images per repository, every
image a container uses, images named by recent release records, and anything
pulled in the last two hours. It always exits 0.

Runs as the last step of every production deploy and daily from
`oren-image-cleanup.timer`.

```bash
# What would go, without removing anything:
DRY_RUN=1 bash /opt/oren/scripts/ops/cleanup-images.sh
# Run it now:
bash /opt/oren/scripts/ops/cleanup-images.sh
```

| Variable | Default | Meaning |
|----------|---------|---------|
| `KEEP_TAGS` | `5` | Newest images kept per repository |
| `KEEP_RELEASES` | `3` | Newest `/opt/oren/releases/*.env` records whose images are kept |
| `GRACE_MINUTES` | `120` | Images pulled more recently than this are kept |
| `DRY_RUN` | `0` | `1` prints what would be removed and removes nothing |

Tests: `node --test scripts/ops/*.test.mjs`.

## `install-image-cleanup.sh`

Installs `infra/production/oren-image-cleanup.{service,timer}` into systemd and
starts the daily timer. Safe to run again. `infra/vps-bootstrap.sh` calls it on
new hosts; run it once by hand on a host bootstrapped before the timer existed:

```bash
sudo bash /opt/oren/scripts/ops/install-image-cleanup.sh
systemctl list-timers oren-image-cleanup.timer
```

## `refresh-strategy-history.sh`

Fetches daily price history from Tiingo for the stocks Oren lists, into
`/opt/oren/strategy-history`, where the strategy gates read it. Each run fetches
at most `MAX_REQUESTS` stale tickers, so it runs hourly from
`oren-strategy-history.timer`. It exits 0 without a token at
`/opt/oren/secrets/tiingo-token`. See
[the runbook](../../infra/runbooks/README.md#strategy-price-history).

| Variable | Default | Meaning |
|----------|---------|---------|
| `MAX_REQUESTS` | `40` | Tiingo requests per run |
| `MAX_AGE_DAYS` | `7` | A ticker's file older than this is fetched again |
| `HISTORY_DIR` | `/opt/oren/strategy-history` | Where the files go |
| `TOKEN_FILE` | `/opt/oren/secrets/tiingo-token` | Tiingo token, read only inside the container |

## `install-strategy-history.sh`

Installs `infra/production/oren-strategy-history.{service,timer}` and starts the
hourly timer. Safe to run again. `infra/vps-bootstrap.sh` calls it.

```bash
sudo bash /opt/oren/scripts/ops/install-strategy-history.sh
systemctl list-timers oren-strategy-history.timer
```
