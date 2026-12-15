#!/usr/bin/env bash
# Full-account canary for the light slice. It takes the same light permit
# as a real job before lint starts. A missing admission socket is a failure,
# not a reason to run the measurement anyway.
# It samples user-<uid>.slice/memory.current, not a child process RSS.
# A 447 MiB child measurement is not an input and is not a success.
set -euo pipefail
[[ $(id -un) == oren-ci-light ]]
SOURCE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
account=oren-ci-light
uid=$(id -u "$account")
slice=${CGROUP_ROOT:-/sys/fs/cgroup}/user.slice/user-$uid.slice/memory.current
[[ -r $slice ]]
/usr/bin/python3 "$SOURCE/light-client.py" "$$"
max_bytes=$(( $(python3 - "$SOURCE/budgets.json" <<'PY'
import json, sys
print(json.load(open(sys.argv[1]))['lightMaxMiB'] * 1024 * 1024)
PY
) ))
app=${APP_DIR:-/home/oren-ci-light/runner-light/_work}
if [[ ! -f $app/apps/web/scripts/lint-bounded.mjs && -n ${CANARY_APP:-} ]]; then
  app=$CANARY_APP
fi
[[ -f $app/apps/web/scripts/lint-bounded.mjs || -f $app/scripts/lint-bounded.mjs ]]
if [[ -f $app/scripts/lint-bounded.mjs ]]; then
  work=$app
else
  work=$app/apps/web
fi
peak=0
sample() {
  local current
  current=$(cat "$slice")
  if (( current > peak )); then peak=$current; fi
}
sample
(
  cd "$work"
  node scripts/lint-bounded.mjs
) &
lint=$!
while kill -0 "$lint" 2>/dev/null; do
  sample
  sleep 0.2
done
wait "$lint"
lint_status=$?
sample
echo "light-slice-peak-bytes=$peak"
echo "light-max-bytes=$max_bytes"
echo "lint-status=$lint_status"
if (( lint_status != 0 )); then
  echo 'canary lint failed; coverage or eslint errors are not a memory pass' >&2
  exit "$lint_status"
fi
if (( peak > max_bytes )); then
  echo 'canary failed: full user-slice peak exceeds the light cap' >&2
  exit 1
fi
echo 'canary passed: full user-slice peak fits the light cap'
