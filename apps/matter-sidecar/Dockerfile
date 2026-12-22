# check=skip=SecretsUsedInArgOrEnv
# The Matter sidecar image (ATT-1000). Build it from the repository root:
#   docker build -f apps/matter-sidecar/Dockerfile -t attraccess/matter-sidecar:local .
# or `pnpm nx run matter-sidecar:docker-build`.
#
# It ships the esbuild bundle (sidecar, health check) and a production install of exactly the pinned matter.js
# packages, nothing else from the monorepo: no sources, no source maps, no dev dependencies, no secrets and no token.
# The sidecar keeps nothing on disk (no volume). See docs/en/plugins/matter/operator.md.
ARG NODE_VERSION=26.15.1
ARG NODE_VERSION_NAME=trixie

# No `--platform=$BUILDPLATFORM` here: balena builds this file from docker-compose.balena.yml with the classic builder,
# which leaves BUILDPLATFORM empty and refuses the FROM line. The stage therefore runs per target platform (under
# emulation for arm64 in CI); `--ignore-scripts` keeps that install cheap, since the bundle needs no install scripts.
FROM node:${NODE_VERSION}-${NODE_VERSION_NAME} AS builder

WORKDIR /app

# Dependencies first, for layer caching (Corepack resolves pnpm from the root package.json packageManager).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
RUN npm install -g corepack@0.36.0 && corepack enable && pnpm install --frozen-lockfile --ignore-scripts

COPY . .

# The bundle, then its install manifest: package.json with the pinned @matter/* versions and a pnpm-lock.yaml pruned
# from the workspace lockfile, so the image installs the versions and checksums the repository was tested with.
ARG COMMIT_SHA=
RUN BUILD_COMMIT="${COMMIT_SHA}" node apps/matter-sidecar/scripts/build.mjs && \
    NX_DAEMON=false node apps/matter-sidecar/scripts/deploy-manifest.mjs && \
    mkdir -p /deploy && \
    cp dist/apps/matter-sidecar/main.js dist/apps/matter-sidecar/healthcheck.js \
       dist/apps/matter-sidecar/verify-image.js dist/apps/matter-sidecar/package.json \
       dist/apps/matter-sidecar/pnpm-lock.yaml /deploy/


# The production install, on the target platform: exactly the pinned matter.js packages from the pruned lockfile.
FROM node:${NODE_VERSION}-${NODE_VERSION_NAME}-slim AS deps

WORKDIR /deploy
COPY --from=builder /deploy /deploy
RUN npm install -g corepack@0.36.0 && corepack enable && \
    pnpm install --prod --frozen-lockfile --ignore-scripts && \
    rm -rf /deploy/node_modules/.pnpm/node_modules/.bin


FROM node:${NODE_VERSION}-${NODE_VERSION_NAME}-slim

# Debian security fixes published after the base image; npm goes because nothing runs it and its bundled packages
# carry CVEs of their own.
# CI passes the current week, so a cached layer does not keep old packages.
ARG OS_PATCH_WEEK=
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/* && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

ARG APP_UID=10001
ARG APP_GID=10001
RUN groupadd -g ${APP_GID} sidecar && useradd -u ${APP_UID} -g ${APP_GID} -M -d /app -s /usr/sbin/nologin sidecar

WORKDIR /app
COPY --from=deps --chown=root:root /deploy /app

# Container defaults. The bind and allowed hosts suit the shipped manifests (host networking, Attraccess reaches the
# sidecar as host.docker.internal); without certificate files a non-loopback bind serves HTTPS with the certificate
# derived from the token. Without a token the sidecar idles with one log line instead of crash-looping.
ENV NODE_ENV=production \
    MATTER_SIDECAR_BIND_HOST=0.0.0.0 \
    MATTER_SIDECAR_ALLOWED_HOSTS=host.docker.internal \
    MATTER_SIDECAR_PORT=8581 \
    MATTER_SIDECAR_IDLE_WITHOUT_TOKEN=true

# Fails the build when the installed matter.js differs from COMPATIBILITY_TABLE, an unexpected file is shipped or a
# token is set.
RUN node /app/verify-image.js && rm /app/verify-image.js

ARG VERSION=
ARG COMMIT_SHA=
LABEL org.opencontainers.image.title="Attraccess Matter sidecar" \
      org.opencontainers.image.description="Matter controller sidecar for the Attraccess Matter plugin" \
      org.opencontainers.image.source="https://github.com/Attraccess/Attraccess" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${COMMIT_SHA}"

USER sidecar

# Liveness only: /health/ready is 503 until the plugin attaches storage, which is normal for an unused sidecar.
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD ["node", "/app/healthcheck.js"]

# Exec form: node is PID 1 and receives SIGTERM directly; the sidecar drains within MATTER_SIDECAR_SHUTDOWN_GRACE_MS.
STOPSIGNAL SIGTERM
CMD ["node", "/app/main.js"]
