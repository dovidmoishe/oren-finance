#!/usr/bin/env bash
# Refreshes the daily price history the strategy gates read, for every stock
# Oren lists, from Tiingo. Each run fetches at most MAX_REQUESTS of the
# stalest tickers, so the hourly timer stays inside Tiingo's limits.
#   sudo bash /opt/oren/scripts/ops/refresh-strategy-history.sh
# Runs the current production API image with no app secrets: only the history
# directory and the Tiingo token file are mounted.
set -euo pipefail

OREN_DIR=${OREN_DIR:-/opt/oren}
HISTORY_DIR=${HISTORY_DIR:-$OREN_DIR/strategy-history}
TOKEN_FILE=${TOKEN_FILE:-$OREN_DIR/secrets/tiingo-token}
MAX_REQUESTS=${MAX_REQUESTS:-40}
MAX_AGE_DAYS=${MAX_AGE_DAYS:-7}

if [[ ! -s "$TOKEN_FILE" ]]; then
  echo "No Tiingo token at $TOKEN_FILE; nothing to do." >&2
  exit 0
fi

# The image production runs now, from the last deploy's release file.
set -a
# shellcheck disable=SC1091
source "$OREN_DIR/.release.env"
set +a
IMAGE=${OREN_API_IMAGE:-ghcr.io/${GHCR_OWNER:?GHCR_OWNER missing from .release.env}/oren-api:${IMAGE_TAG:?IMAGE_TAG missing from .release.env}}

mkdir -p "$HISTORY_DIR"
chmod 755 "$HISTORY_DIR"

exec docker run --rm \
  --name oren-strategy-history \
  --user 0:0 \
  --cap-drop ALL \
  --security-opt no-new-privileges:true \
  --read-only --tmpfs /tmp \
  --memory 512m \
  -v "$HISTORY_DIR:/history" \
  -v "$TOKEN_FILE:/run/tiingo-token:ro" \
  "$IMAGE" \
  node dist/src/strategies/history-refresh.cli.js \
  --dir /history \
  --token-file /run/tiingo-token \
  --max-requests "$MAX_REQUESTS" \
  --max-age-days "$MAX_AGE_DAYS"
