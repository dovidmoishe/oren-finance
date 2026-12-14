# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS build
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# The store mount is a different filesystem from the image layer.
ENV pnpm_config_store_dir=/pnpm/store
ENV pnpm_config_package_import_method=copy
ENV NEXT_TELEMETRY_DISABLED=1 DOCS_STANDALONE=1
# Uses the pnpm version pinned in packageManager.
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=oren-docs-pnpm-store,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile
COPY . .
RUN --mount=type=cache,id=oren-docs-next-cache,target=/app/.next/cache,sharing=locked \
    pnpm build

FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
