#!/usr/bin/env bash
# Prints the COMPOSE_PROFILES value for production from services.env.
#   bash infra/production/compose-profiles.sh [services.env] [host dir]
# Run from /opt/oren on the VPS; the defaults match that layout.
set -euo pipefail

file="${1:-infra/production/services.env}"
host_dir="${2:-.}"

# The env file whose presence turns on a `host` profile.
host_file() {
  case "$1" in
    delegated-trades) echo .env.signer-gate ;;
    *) return 1 ;;
  esac
}

profiles=()
while IFS= read -r line || [[ -n "$line" ]]; do
  line="${line%%#*}"
  line="${line//[[:space:]]/}"
  [[ -z "$line" ]] && continue
  if [[ ! "$line" =~ ^([a-z][a-z0-9-]*)=(on|off|host)$ ]]; then
    echo "Invalid line in $file: $line" >&2
    exit 1
  fi
  profile="${BASH_REMATCH[1]}"
  mode="${BASH_REMATCH[2]}"
  case "$mode" in
    on) profiles+=("$profile") ;;
    off) ;;
    host)
      marker=$(host_file "$profile") || {
        echo "Profile $profile has no host file; use on or off." >&2
        exit 1
      }
      if [[ -f "$host_dir/$marker" ]]; then profiles+=("$profile"); fi
      ;;
  esac
done < "$file"

(IFS=,; echo "${profiles[*]:-}")
