# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /repo/apps/admin
RUN corepack enable
# A file: dependency that pnpm copies into node_modules at install time, so it
# must be present before the install.
COPY apps/web/components/shell/AnimatedIcons /repo/apps/web/components/shell/AnimatedIcons
COPY apps/admin/package.json apps/admin/pnpm-lock.yaml apps/admin/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=oren-admin-pnpm,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store
# Least-frequently changed first; src changes on most commits.
COPY apps/admin/index.html apps/admin/tsconfig.json apps/admin/vite.config.ts apps/admin/postcss.config.mjs ./
COPY apps/admin/public ./public
COPY apps/admin/src ./src
RUN pnpm build

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS runtime
ENV ADMIN_API_UPSTREAM=oren-api-1:3000
# Run Caddy as an unprivileged user. It listens on :8080, so it needs no
# capability: drop the image's file capability (cap_net_bind_service), which
# would otherwise make exec fail when the container drops all capabilities.
RUN setcap -r /usr/bin/caddy \
 && addgroup -S -g 10001 caddy \
 && adduser -S -D -H -u 10001 -G caddy caddy \
 && chown -R caddy:caddy /config /data
COPY apps/admin/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/admin/dist /srv
USER caddy
EXPOSE 8080
