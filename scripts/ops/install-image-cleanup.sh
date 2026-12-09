#!/usr/bin/env bash
# Installs and starts the daily image cleanup timer. Safe to run again.
#   sudo bash scripts/ops/install-image-cleanup.sh
# Called by infra/vps-bootstrap.sh; run it once by hand on a host bootstrapped
# before the timer existed (from /opt/oren after a deploy, or a checkout).
# The systemd units live in infra/production/ beside the other host config.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run with sudo/root." >&2
  exit 1
fi

ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
SOURCE=$ROOT/infra/production
UNITS=${OREN_SYSTEMD_DIR:-/etc/systemd/system}

for unit in oren-image-cleanup.service oren-image-cleanup.timer; do
  install -m 644 "$SOURCE/$unit" "$UNITS/$unit"
done
systemctl daemon-reload
systemctl enable --now oren-image-cleanup.timer
echo "oren-image-cleanup.timer enabled: $(systemctl show -p NextElapseUSecRealtime --value oren-image-cleanup.timer)"
