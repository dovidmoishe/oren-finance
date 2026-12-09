#!/usr/bin/env bash
# Removes old Oren release and preview images so the VPS disk does not fill.
#   bash /opt/oren/infra/production/cleanup-images.sh
# Runs after every production deploy and daily from oren-image-cleanup.timer.
#
# For each ghcr.io/<owner>/oren-{app,api,admin,docs} repository it keeps:
#   - the newest KEEP_TAGS images by creation time (default 5),
#   - every image any container uses, running or stopped (PR previews too),
#   - images named by the newest KEEP_RELEASES production release records
#     (/opt/oren/releases/*.env, default 3) and by the current production,
#     admin and docs release files, so a rollback does not need a pull,
#   - images tagged or pulled within the last GRACE_MINUTES (default 120), so
#     a deploy between its pull and its `up` never loses its image.
# Everything else in those repositories is untagged with `docker image rm`,
# never --force. Other images (postgres, redis, caddy, ...) are only touched
# when dangling. Volumes, containers and services are never touched.
#
# DRY_RUN=1 prints what would be removed and removes nothing.
# The script always exits 0: cleanup must never fail a deploy.
set -uo pipefail

KEEP_TAGS=${KEEP_TAGS:-5}
KEEP_RELEASES=${KEEP_RELEASES:-3}
GRACE_MINUTES=${GRACE_MINUTES:-120}
DRY_RUN=${DRY_RUN:-0}
OREN_ROOT=${OREN_ROOT:-/opt/oren}
DF_PATH=${DF_PATH:-/}
JOURNAL_MAX=${JOURNAL_MAX:-500M}
BUILDER_MAX_AGE=${BUILDER_MAX_AGE:-168h}
LOCK_FILE=${CLEANUP_LOCK:-$OREN_ROOT/.cleanup-images.lock}
REPO_PATTERN='^ghcr[.]io/[a-z0-9-]+/oren-(app|api|admin|docs)$'

log() { printf '[cleanup-images] %s\n' "$*"; }

dry() { [[ "$DRY_RUN" == 1 ]]; }

# Available KiB on the filesystem holding DF_PATH, or empty when unknown.
available_kib() { df -Pk "$DF_PATH" 2>/dev/null | awk 'NR == 2 { print $4 }'; }

report_disk() {
  log "disk ($1): $(df -Ph "$DF_PATH" 2>/dev/null | awk 'NR == 2 { print $3 " used, " $4 " free, " $5 " full" }')"
}

# Image IDs that must stay: used by containers or named by a release record.
# Fails (and so stops any removal) when containers cannot be listed.
protected_ids() {
  local containers ref file
  containers=$(docker ps -a -q --no-trunc) || return 1
  if [[ -n "$containers" ]]; then
    # shellcheck disable=SC2086 # one container ID per word
    docker container inspect --format '{{.Image}}' $containers || return 1
  fi
  {
    if [[ -d "$OREN_ROOT/releases" ]]; then
      # shellcheck disable=SC2012 # release files are named <sha>.env
      ls -1t "$OREN_ROOT/releases/" 2>/dev/null | grep -E '^[a-f0-9]{40}\.env$' | head -n "$KEEP_RELEASES" |
        sed "s|^|$OREN_ROOT/releases/|"
    fi
    printf '%s\n' "$OREN_ROOT/.release.env" \
      "$OREN_ROOT/admin-release/release.env" "$OREN_ROOT/admin-release/previous-release.env" \
      "$OREN_ROOT/docs/release.env" "$OREN_ROOT/docs/previous-release.env"
  } | while IFS= read -r file; do
    [[ -r "$file" ]] || continue
    awk -F= '
      /^[A-Z_]*_IMAGE=/ { sub(/^[^=]*=/, ""); if ($0 != "") print }
      /^GHCR_OWNER=/ { owner = $2 }
      /^IMAGE_TAG=/ { tag = $2 }
      END { if (owner != "" && tag != "") { print "ghcr.io/" owner "/oren-api:" tag; print "ghcr.io/" owner "/oren-app:" tag } }
    ' "$file"
  done | sort -u | while IFS= read -r ref; do
    # A recorded image that is no longer on the host has nothing to protect.
    docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null || true
  done
}

# Prints "<ref>\t<id>\t<size>\t<created>" for every reference to remove.
# Input files: refs ("repo\ttag\tdigest\tid"), facts ("id\tcreated\tlasttag\tsize"),
# protected (one id per line).
select_removals() {
  awk -F'\t' -v keep="$KEEP_TAGS" -v now="$(date +%s)" -v grace="$((GRACE_MINUTES * 60))" '
    # Seconds since the epoch for an RFC 3339 time; -1 when it cannot be read.
    function epoch(t,   d, y, m, day, h, mi, s, rest, off, sign, a, yy, mm, days) {
      if (t !~ /^[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][T ][0-9][0-9]:[0-9][0-9]:[0-9][0-9]/) return -1
      y = substr(t, 1, 4) + 0; m = substr(t, 6, 2) + 0; day = substr(t, 9, 2) + 0
      h = substr(t, 12, 2) + 0; mi = substr(t, 15, 2) + 0; s = substr(t, 18, 2) + 0
      rest = substr(t, 20); sub(/^\.[0-9]+/, "", rest); sub(/^ /, "", rest)
      off = 0
      if (rest ~ /^[+-][0-9][0-9]:?[0-9][0-9]/) {
        sign = substr(rest, 1, 1) == "-" ? -1 : 1
        gsub(/:/, "", rest)
        off = sign * (substr(rest, 2, 2) * 3600 + substr(rest, 4, 2) * 60)
      }
      # Days from civil (Howard Hinnant), valid for the Gregorian calendar.
      yy = m <= 2 ? y - 1 : y
      a = int(yy / 400); mm = m > 2 ? m - 3 : m + 9
      days = a * 146097 + (yy - a * 400) * 365 + int((yy - a * 400) / 4) - int((yy - a * 400) / 100) \
        + int((153 * mm + 2) / 5) + day - 1 - 719468
      return days * 86400 + h * 3600 + mi * 60 + s - off
    }
    FILENAME == ARGV[1] { keepid[$1] = 1; next }
    FILENAME == ARGV[2] { created[$1] = $2; tagged[$1] = $3; size[$1] = $4; next }
    {
      repo = $1; tag = $2; digest = $3; id = $4
      key = repo SUBSEP id
      if (!(key in seen)) { seen[key] = 1; order[repo] = order[repo] id " " }
      if (tag != "<none>" && tag != "") tags[key] = tags[key] repo ":" tag "\n"
      else if (digest != "<none>" && digest != "") digests[key] = digests[key] repo "@" digest "\n"
    }
    END {
      for (repo in order) {
        n = split(order[repo], ids, " ")
        # Newest first by creation time; unreadable times sort as newest (kept).
        for (i = 1; i <= n; i++) {
          at[i] = epoch(created[ids[i]]); if (at[i] < 0) at[i] = now
        }
        for (i = 2; i <= n; i++) {
          v = ids[i]; t = at[i]
          for (j = i - 1; j >= 1 && at[j] < t; j--) { ids[j + 1] = ids[j]; at[j + 1] = at[j] }
          ids[j + 1] = v; at[j + 1] = t
        }
        for (i = keep + 1; i <= n; i++) {
          id = ids[i]
          if (id in keepid) continue
          last = epoch(tagged[id])
          if (last >= 0 && now - last < grace) continue
          key = repo SUBSEP id
          list = (key in tags) ? tags[key] : digests[key]
          m = split(list, refs, "\n")
          for (k = 1; k <= m; k++) if (refs[k] != "") printf "%s\t%s\t%s\t%s\n", refs[k], id, size[id], created[id]
        }
      }
    }
  ' "$1" "$2" "$3"
}

remove_old_images() {
  local work refs ids protected removals ref id size created removed=0 failed=0 reclaim=0
  work=$(mktemp -d) || { log 'cannot create a work directory; skipping image removal'; return; }
  refs="$work/refs"; ids="$work/ids"; protected="$work/protected"; removals="$work/removals"

  if ! docker image ls --digests --no-trunc --format '{{.Repository}}{{"\t"}}{{.Tag}}{{"\t"}}{{.Digest}}{{"\t"}}{{.ID}}' >"$work/all"; then
    log 'cannot list images; skipping image removal'
    rm -rf "$work"; return
  fi
  awk -F'\t' -v pattern="$REPO_PATTERN" '$1 ~ pattern' "$work/all" >"$refs"
  cut -f4 "$refs" | sort -u >"$ids"
  if [[ ! -s "$ids" ]]; then
    log 'no Oren images found'
    rm -rf "$work"; return
  fi
  log "repositories: $(cut -f1 "$refs" | sort -u | tr '\n' ' ')"
  # shellcheck disable=SC2046 # one image ID per word
  if ! docker image inspect --format '{{.Id}}{{"\t"}}{{.Created}}{{"\t"}}{{.Metadata.LastTagTime}}{{"\t"}}{{.Size}}' $(cat "$ids") >"$work/facts"; then
    log 'cannot inspect images; skipping image removal'
    rm -rf "$work"; return
  fi
  if ! protected_ids >"$protected"; then
    log 'cannot list containers; skipping image removal so in-use images stay safe'
    rm -rf "$work"; return
  fi
  select_removals "$protected" "$work/facts" "$refs" >"$removals"

  if [[ ! -s "$removals" ]]; then
    log "nothing to remove (kept newest $KEEP_TAGS per repository, in-use and released images)"
    rm -rf "$work"; return
  fi
  while IFS=$'\t' read -r ref id size created; do
    if dry; then
      log "would remove $ref (${id:7:12}, created $created, ${size:-?} bytes)"
      removed=$((removed + 1)); reclaim=$((reclaim + ${size:-0}))
    elif docker image rm "$ref" >/dev/null; then
      log "removed $ref (${id:7:12}, created $created, ${size:-?} bytes)"
      removed=$((removed + 1)); reclaim=$((reclaim + ${size:-0}))
    else
      log "could not remove $ref; leaving it"
      failed=$((failed + 1))
    fi
  done <"$removals"
  if dry; then
    log "dry run: would remove $removed image references (up to $((reclaim / 1048576)) MiB; shared layers free less)"
  else
    log "removed $removed image references, $failed failed"
  fi
  rm -rf "$work"
}

prune_dangling_images() {
  if dry; then
    log "dry run: would prune $(docker image ls -q --filter dangling=true 2>/dev/null | wc -l | tr -d ' ') dangling images"
  else
    # Dangling only (no --all): untagged layers nothing refers to.
    docker image prune -f >/dev/null || log 'dangling image prune failed; continuing'
  fi
}

prune_build_cache() {
  if dry; then
    log "dry run: would prune build cache older than $BUILDER_MAX_AGE"
  else
    docker builder prune -f --filter "until=$BUILDER_MAX_AGE" >/dev/null || log 'build cache prune failed; continuing'
  fi
}

vacuum_journal() {
  if ! command -v journalctl >/dev/null 2>&1; then
    log 'journalctl not found; skipping journal vacuum'
  elif [[ "$(id -u)" != 0 ]]; then
    log 'not root; skipping journal vacuum (the daily timer runs it as root)'
  elif dry; then
    log "dry run: would vacuum the journal to $JOURNAL_MAX"
  else
    journalctl --vacuum-size="$JOURNAL_MAX" >/dev/null 2>&1 || log 'journal vacuum failed; continuing'
  fi
}

main() {
  if [[ ! "$KEEP_TAGS" =~ ^[0-9]+$ || "$KEEP_TAGS" -lt 1 ]]; then
    log "KEEP_TAGS must be a positive integer, got '$KEEP_TAGS'; using 5"
    KEEP_TAGS=5
  fi
  [[ "$KEEP_RELEASES" =~ ^[0-9]+$ ]] || KEEP_RELEASES=3
  [[ "$GRACE_MINUTES" =~ ^[0-9]+$ ]] || GRACE_MINUTES=120

  if command -v flock >/dev/null 2>&1; then
    # Opened read-only: the root timer creates the file, the deploy user can still lock it.
    [[ -e "$LOCK_FILE" ]] || { : >"$LOCK_FILE"; } 2>/dev/null
    if ! exec 9<"$LOCK_FILE"; then
      log "cannot open $LOCK_FILE; skipping"
      return
    fi
    if ! flock -n 9; then
      log 'another cleanup is running; skipping'
      return
    fi
  else
    log 'flock not found; running without a lock'
  fi
  if ! command -v docker >/dev/null 2>&1; then
    log 'docker not found; skipping'
    return
  fi

  dry && log 'DRY_RUN=1: nothing will be removed'
  local before after
  before=$(available_kib)
  report_disk before
  remove_old_images
  prune_dangling_images
  prune_build_cache
  vacuum_journal
  after=$(available_kib)
  report_disk after
  if [[ "$before" =~ ^[0-9]+$ && "$after" =~ ^[0-9]+$ ]]; then
    log "freed about $(((after - before) / 1024)) MiB"
  fi
}

# A subshell, so even an unexpected error inside main cannot change the exit code.
(main)
exit 0
