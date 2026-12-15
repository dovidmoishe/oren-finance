# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS base
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# The store mount is a different filesystem from the image layer.
ENV pnpm_config_store_dir=/pnpm/store
ENV pnpm_config_package_import_method=copy
RUN corepack enable

# Builds from the repository root (see Dockerfile.dockerignore): the API links
# packages/contracts, the wire types it shares with the web and mobile apps.
# The lockfile's link:../../packages/contracts resolves from /app to
# /packages/contracts, so the package sits there in every stage.
FROM base AS dependencies
COPY apps/api/package.json apps/api/pnpm-lock.yaml apps/api/pnpm-workspace.yaml ./
COPY packages/contracts/package.json /packages/contracts/package.json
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
COPY packages/contracts /packages/contracts
COPY apps/api ./
# The build compiles packages/contracts into its dist/ first; Node loads the
# contracts from there at runtime.
RUN pnpm_config_cache_dir=/app/.pnpm-cache pnpm build \
    && chmod -R a+rX lib/db /packages/contracts

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
# Least-frequently changed first.
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/package.json ./package.json
COPY --from=build /packages/contracts/package.json /packages/contracts/package.json
COPY --from=build /packages/contracts/dist /packages/contracts/dist
COPY --from=build /app/lib/db ./lib/db
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
CMD ["node", "dist/src/main"]
