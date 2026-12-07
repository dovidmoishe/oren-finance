# syntax=docker/dockerfile:1
# Production runtime for a web build made on the release runner by
# infra/ci/build-app-release.sh, which stages this context. Previews and
# local builds use ./Dockerfile. Keep the runtime settings in step with it.
FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
# ffmpeg encodes the Wrapped video (lib/wrapped-video.ts).
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Least-frequently changed first.
COPY --chown=node:node node_modules ./node_modules
COPY --chown=node:node public ./public
COPY --chown=node:node standalone ./
COPY --chown=node:node static ./.next/static
USER node
EXPOSE 3000
CMD ["node", "server.js"]
