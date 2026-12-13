#!/usr/bin/env bash
set -euo pipefail

# Run from /opt/oren via cron. Sync backups to encrypted off-VPS storage too.
# The dump includes growth tables. Raw growth rows also expire inside the API.
umask 077
cd /opt/oren
mkdir -p backups
chmod 700 backups
partial=$(mktemp backups/.dump.XXXXXX)
trap 'rm -f -- "$partial"' EXIT
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup_path="backups/oren-${timestamp}.sql.gz"
docker compose --env-file .env --env-file .release.env -f deploy.yml exec -T db \
  sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip -9 > "$partial"
gzip -t "$partial"
mv -- "$partial" "${backup_path}"
find backups -type f -name 'oren-*.sql.gz' -mmin +20159 -delete
echo "Created ${backup_path}"
