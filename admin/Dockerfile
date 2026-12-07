# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS build
WORKDIR /repo/admin
RUN corepack enable
# A file: dependency that pnpm copies into node_modules at install time, so it
# must be present before the install.
COPY app/components/shell/AnimatedIcons /repo/app/components/shell/AnimatedIcons
COPY admin/package.json admin/pnpm-lock.yaml admin/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=oren-admin-pnpm,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --store-dir=/pnpm/store
# Least-frequently changed first; src changes on most commits.
COPY admin/index.html admin/tsconfig.json admin/vite.config.ts admin/postcss.config.mjs ./
COPY admin/public ./public
COPY admin/src ./src
RUN pnpm build

FROM caddy:2.10.2-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d AS runtime
ENV ADMIN_API_UPSTREAM=oren-api-1:3000
# Run Caddy as an unprivileged user. It listens on :8080, so it needs no
# capability: drop the image's file capability (cap_net_bind_service), which
# would otherwise make exec fail when the container drops all capabilities.
RUN setcap -r /usr/bin/caddy \
 && addgroup -S -g 10001 caddy \
 && adduser -S -D -H -u 10001 -G caddy caddy \
 && chown -R caddy:caddy /config /data
COPY admin/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/admin/dist /srv
USER caddy
EXPOSE 8080
