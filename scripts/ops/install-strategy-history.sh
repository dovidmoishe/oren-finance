#!/usr/bin/env bash
# Installs and starts the hourly strategy history timer. Safe to run again.
#   sudo bash scripts/ops/install-strategy-history.sh
# Called by infra/vps-bootstrap.sh. The timer does nothing until a Tiingo
# token is at /opt/oren/secrets/tiingo-token (root, mode 600).
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run with sudo/root." >&2
  exit 1
fi

ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
SOURCE=$ROOT/infra/production
UNITS=${OREN_SYSTEMD_DIR:-/etc/systemd/system}

for unit in oren-strategy-history.service oren-strategy-history.timer; do
  install -m 644 "$SOURCE/$unit" "$UNITS/$unit"
done
systemctl daemon-reload
systemctl enable --now oren-strategy-history.timer
echo "oren-strategy-history.timer enabled: $(systemctl show -p NextElapseUSecRealtime --value oren-strategy-history.timer)"
