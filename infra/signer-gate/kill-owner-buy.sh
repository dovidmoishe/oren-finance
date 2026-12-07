#!/usr/bin/env bash
set -euo pipefail

cd /opt/oren
umask 077
halt_failed=0
test -f .env.api
test -f .env.signer-gate
compose=(docker compose --env-file .env --env-file .release.env -f deploy.yml)

# Stop signing immediately, even if restarting the disabled gate later fails.
"${compose[@]}" --profile delegated-trades stop signer-gate >/dev/null 2>&1 ||
  docker stop oren-signer-gate-1 >/dev/null

# Halt signing in the database too. The gate checks this switch before every
# signature and broadcast, so it holds across restarts and deploys until
# enable-owner-buy resumes it. A failure here must not block the rest of the kill.
"${compose[@]}" run --rm --no-deps -T api-migrate \
  node lib/db/signing-control.mjs halt kill-owner-buy >/dev/null || {
  halt_failed=1
  echo 'Could not set the database signing halt; continuing with the env kill.' >&2
}

# A deploy holds this lock around `compose up`. Wait for it, so a release that
# read the old env files cannot restart signing after this script finishes.
# Signing is already stopped above, so waiting here is safe.
exec 9>/opt/oren/.compose.lock
flock -w 600 9 || {
  echo 'Signer gate is stopped, but the deploy lock did not free within 10 minutes; settings were not rewritten. Re-run the kill.' >&2
  exit 1
}
api_file=$(mktemp /opt/oren/.env.api.kill.XXXXXX)
gate_file=$(mktemp /opt/oren/.env.signer-gate.kill.XXXXXX)
trap 'rm -f "$api_file" "$gate_file"' EXIT
sed -e 's/^MCP_DELEGATED_TRADES_ENABLED=true$/MCP_DELEGATED_TRADES_ENABLED=false/' \
    -e 's/^MCP_DELEGATED_BUYS_ENABLED=true$/MCP_DELEGATED_BUYS_ENABLED=false/' \
    -e 's/^MCP_DELEGATED_SELLS_ENABLED=true$/MCP_DELEGATED_SELLS_ENABLED=false/' \
    .env.api > "$api_file"
sed -e 's/^SIGNER_GATE_ENABLED=true$/SIGNER_GATE_ENABLED=false/' \
    -e 's/^SIGNER_GATE_BUYS_ENABLED=true$/SIGNER_GATE_BUYS_ENABLED=false/' \
    -e 's/^SIGNER_GATE_SELLS_ENABLED=true$/SIGNER_GATE_SELLS_ENABLED=false/' \
    .env.signer-gate > "$gate_file"
chmod 600 "$api_file" "$gate_file"
mv "$api_file" .env.api
mv "$gate_file" .env.signer-gate
"${compose[@]}" up -d --no-deps --wait --wait-timeout 120 api >/dev/null
"${compose[@]}" --profile delegated-trades up -d --no-deps --wait --wait-timeout 120 signer-gate >/dev/null
"${compose[@]}" exec -T -e "HALT_FAILED=$halt_failed" api node -e '
  if (process.env.MCP_DELEGATED_TRADES_ENABLED !== "false") process.exit(1);
  fetch("http://signer-gate:3001/health").then(r => r.json()).then(body => {
    if (!body.ok || body.signingEnabled !== false) process.exitCode = 1;
    if (process.env.HALT_FAILED !== "1" && body.signingHalted !== true) process.exitCode = 1;
  }).catch(() => { process.exitCode = 1; });
'
echo 'Owner-only delegated trading is disabled; signer grant still requires browser revocation.'
if [ "$halt_failed" = 1 ]; then
  echo 'The database signing halt was not set. Set it by hand: docker compose ... run --rm --no-deps api-migrate node lib/db/signing-control.mjs halt kill-owner-buy' >&2
  exit 1
fi
