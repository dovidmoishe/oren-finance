#!/usr/bin/env bash
# Builds the production web app on the release runner and stages the context
# for apps/web/release.Dockerfile. Building here reuses the runner's pnpm cache
# instead of restoring a ~35s dependency layer from the Actions cache.
# Previews and local images still build with apps/web/Dockerfile.
set -euo pipefail

out=${1:?usage: build-app-release.sh <staging-dir>}
cd "$(dirname "$0")/../../apps/web"

pnpm install --frozen-lockfile
node scripts/validate-mcp-signer-config.mjs
# The release waits for master CI, whose App build job type-checks this commit.
OREN_SKIP_BUILD_TYPECHECK=1 NEXT_TELEMETRY_DISABLED=1 pnpm build

rm -rf "$out"
mkdir -p "$out"
mv .next/standalone/node_modules "$out/node_modules"
# A fresh build writes new mtimes. Fixing them keeps this layer's digest the
# same until dependencies change, so the registry and the VPS skip it.
find "$out/node_modules" -exec touch -h -d @0 {} +
cp -a .next/standalone "$out/standalone"
cp -a .next/static "$out/static"
cp -a public "$out/public"
# Served from separately uploaded media, as apps/web/Dockerfile.dockerignore keeps them out.
rm -rf "$out/public/videos"
