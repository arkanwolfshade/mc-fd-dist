# Chainguard's free node images carry only the "latest" tags, so each is pinned by digest and
# Dependabot moves the digest (ADR 0027). The two stages must stay on the same Node major,
# because the first installs node_modules and the second runs them.
# Builds on the CI runner rather than the server, which is too small to build the app comfortably.
FROM cgr.dev/chainguard/node:latest-dev@sha256:75ec75b4c465c7b4c7fe540cdd83e11d45d4f734bc89be49c6b88d8923d447b6 AS build
# Root owns /app and can give /data to user 1000, and this stage is discarded: only files are
# copied out of it, never its user.
# hadolint ignore=DL3002
USER 0
WORKDIR /app
COPY package.json package-lock.json ./
# Nothing is compiled: better-sqlite3 and argon2 load the prebuilt binaries they ship, and
# allowScripts in package.json denies better-sqlite3's compile.
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
# The data folder is made here and copied with its owner. Named volumes copy this ownership
# when they are first created.
RUN mkdir -p /data/backups && chown -R 1000:1000 /data

FROM cgr.dev/chainguard/node:latest@sha256:7433beeb774f19e8b435f7028d2ceac9866b66b1b19ca90c433f39c44a7f531f
# Links the published package to the repository on GitHub.
LABEL org.opencontainers.image.source=https://github.com/arkanwolfshade/mc-fd-dist \
      org.opencontainers.image.licenses=MIT
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATABASE_PATH=/data/mc-fd-dist.db \
    CLIENT_DIR=/app/dist/client \
    TRUST_PROXY=true
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build --chown=1000:1000 /data /data
# The base image starts "node" itself. Clearing that keeps "docker compose exec/run app node ..."
# in the deploy scripts working as they are.
ENTRYPOINT []
# Number 1000, as before, because the live data volume is owned by it. The base image's own
# "node" user is 65532. Numeric, so that hosts can check it isn't root.
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server/main.js"]
