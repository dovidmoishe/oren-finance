# syntax=docker/dockerfile:1

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS base
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# The store mount is a different filesystem from the image layer.
ENV pnpm_config_store_dir=/pnpm/store
ENV pnpm_config_package_import_method=copy
RUN corepack enable

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Mounts reuse the store and the full-metadata mirror on a warm builder.
# The verification record is copied into the layer so a GitHub Actions
# layer-cache hit still skips the registry.
RUN --mount=type=cache,id=oren-api-pnpm-store,target=/pnpm/store,sharing=locked \
    --mount=type=cache,id=oren-api-pnpm-cache,target=/pnpm/cache,sharing=locked \
    pnpm_config_cache_dir=/pnpm/cache pnpm install --frozen-lockfile \
    && mkdir -p /app/.pnpm-cache \
    && cp -a /pnpm/cache/lockfile-verified.jsonl /app/.pnpm-cache/lockfile-verified.jsonl

# Pruned before any source is copied, so a source change reuses this stage and
# the runtime node_modules layer. Pruning keeps pnpm's hard links (a fresh
# --prod install duplicates the esbuild binaries), and the verification
# record lets it skip the registry.
FROM dependencies AS production-dependencies
RUN pnpm_config_cache_dir=/app/.pnpm-cache pnpm prune --prod \
    && chmod a+r package.json

FROM dependencies AS build
COPY . ./
RUN pnpm_config_cache_dir=/app/.pnpm-cache pnpm build \
    && chmod -R a+rX lib/db

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
# Least-frequently changed first.
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/package.json ./package.json
COPY --from=build /app/lib/db ./lib/db
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/src/main"]
