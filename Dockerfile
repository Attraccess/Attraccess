ARG NODE_VERSION=26.15.1
ARG NODE_VERSION_NAME=trixie

FROM node:${NODE_VERSION}-${NODE_VERSION_NAME} AS builder

# System deps required for native Node modules and tooling
# - python3/py3-pip: node-gyp and Python-based tooling
# - python3-setuptools: provides the distutils shim on Python 3.12+ for
#   node-gyp source builds of native modules when no prebuilt binary matches
#   the platform (bcrypt and better-sqlite3 ship prebuilds for ours)
# - build-base (make, g++, etc.): compile native deps when prebuilds are unavailable
# - libstdc++: runtime for some native modules (e.g., sharp)
RUN apt-get update && apt-get install -y \
    python3 \
    python3-venv \
    python3-pip \
    python3-setuptools \
    build-essential \
    libstdc++6 \
    git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package.json, lockfile, pnpm settings and patches first for better layer caching
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/

# Install dependencies (Corepack resolves pnpm from root package.json packageManager;
# Node 25 and later no longer bundle it)
RUN npm install -g corepack@0.37.0 && corepack enable && pnpm install --frozen-lockfile

# Copy the rest of the application
COPY . .

# CI supplies tested installers and firmware. Bundle and validate them without
# recompiling either deliverable inside the server image.
RUN node apps/api/copy-companion-into-assets.js && \
    node apps/api/copy-attractap-firmware-into-assets.js && \
    node scripts/checks/validate-api-assets.mjs --companion=all --attractap && \
    pnpm nx run-many -t build --projects=api,frontend

# Fail loudly if the image would ship without any firmware — an empty manifest
# breaks OTA updates and the /api/attractap/firmwares endpoint (ATT-715).
RUN node scripts/checks/validate-api-assets.mjs --assets-dir=dist/apps/api/assets --companion=all --attractap --compare-to=apps/api/src/assets

# Nx writes a pruned pnpm-lock.yaml, a pnpm-workspace.yaml (allowBuilds, patchedDependencies) and the
# patches it needs next to the generated package.json, so the API installs as a project of its own.
RUN mkdir -p /app/deploy && cp -R dist/apps/api /app/deploy/api && \
    cd /app/deploy/api && pnpm install --prod --frozen-lockfile

# onnxruntime-node (the model that finds the main object of a resource picture) ships the libraries of every
# operating system and architecture. The image keeps the core library of its own platform: libonnxruntime.so.1
# and onnxruntime_binding.node. The build stops when the package's layout changed (no bin/napi-v*/linux/<arch>),
# and scripts/checks/verify-server-image.mjs fails it if more is left.
RUN case "$(uname -m)" in aarch64|arm64) ort_arch=arm64 ;; *) ort_arch=x64 ;; esac && \
    for bin in /app/deploy/api/node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*; do \
      if [ ! -d "$bin/linux/$ort_arch" ]; then \
        echo "onnxruntime-node changed its layout: no $bin/linux/$ort_arch" >&2; exit 1; \
      fi; \
      find "$bin" -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} + && \
      find "$bin/linux" -mindepth 1 -maxdepth 1 ! -name "$ort_arch" -exec rm -rf {} + && \
      find "$bin/linux/$ort_arch" -mindepth 1 -maxdepth 1 \
        ! -name libonnxruntime.so.1 ! -name onnxruntime_binding.node -exec rm -rf {} + ; \
    done

# TypeScript comes in as an optional peer (@nestjs/swagger, mjml, typeorm). The server never loads it.
# scripts/checks/verify-server-image.mjs fails the image build if a copy is left.
RUN rm -rf /app/deploy/api/node_modules/.pnpm/typescript@* /app/deploy/api/node_modules/.pnpm/@typescript+typescript*


# esp-coredump and the ESP GDB binaries for server-side coredump symbolication. A stage of its own, because
# the slim runtime has no curl; the full image uses the same Debian release, so the venv works in the runtime.
FROM node:${NODE_VERSION}-${NODE_VERSION_NAME} AS esp-tools

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

# The GDB tarballs come straight from Espressif's binutils-gdb releases (PlatformIO, which used to fetch
# them, is no longer part of the firmware toolchain). The image has no libpython, so the GDB launchers run
# the *-gdb-no-python binaries and the Python-linked *-gdb-3.* variants are never used.
ARG ESP_GDB_VERSION=16.2_20250324
RUN python3 -m venv /opt/venv && \
    /opt/venv/bin/pip install --no-cache-dir --upgrade pip && \
    /opt/venv/bin/pip install --no-cache-dir esp-coredump && \
    /opt/venv/bin/pip uninstall -y pip && \
    mkdir -p /opt/esp-gdb && cd /opt/esp-gdb && \
    arch="$(uname -m)"; case "$arch" in aarch64|arm64) gdb_arch=aarch64-linux-gnu ;; *) gdb_arch=x86_64-linux-gnu ;; esac && \
    curl -fsSL -o xtensa-gdb.tar.gz "https://github.com/espressif/binutils-gdb/releases/download/esp-gdb-v${ESP_GDB_VERSION}/xtensa-esp-elf-gdb-${ESP_GDB_VERSION}-${gdb_arch}.tar.gz" && \
    curl -fsSL -o riscv-gdb.tar.gz "https://github.com/espressif/binutils-gdb/releases/download/esp-gdb-v${ESP_GDB_VERSION}/riscv32-esp-elf-gdb-${ESP_GDB_VERSION}-${gdb_arch}.tar.gz" && \
    tar -xzf xtensa-gdb.tar.gz && tar -xzf riscv-gdb.tar.gz && \
    rm -f xtensa-gdb.tar.gz riscv-gdb.tar.gz && \
    find /opt/esp-gdb -path '*/bin/*-gdb-3.*' -delete


# The runtime has no build tools (no compilers, git, curl or wget): add what the server needs explicitly.
FROM node:${NODE_VERSION}-${NODE_VERSION_NAME}-slim

ARG APP_UID=10001
ARG APP_GID=10001

# Create unprivileged user for runtime with fixed UID/GID
RUN groupadd -g ${APP_GID} appuser && useradd -u ${APP_UID} -g ${APP_GID} -m -d /app -s /usr/sbin/nologin appuser

# Set working directory
WORKDIR /app

# Minimal runtime libs for native Node modules and privilege drop.
# - python3: runs esp-coredump for server-side coredump symbolication
# - openssh-client: the WAGO plugin spawns ssh, ssh-agent, ssh-add, ssh-keygen and ssh-keyscan
# - ca-certificates: the system trust store the full image had (Node's --use-system-ca, Python)
# - tzdata: compose files set TZ
# The upgrade picks up Debian security fixes published after the base image. npm goes: nothing runs it (the API
# downloads plugins itself), and its bundled packages carry CVEs of their own.
# CI passes the current week, so a cached layer does not keep old packages.
ARG OS_PATCH_WEEK=
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends \
    ca-certificates \
    libstdc++6 \
    gosu \
    openssh-client \
    python3 \
    python3-venv \
    tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY --from=esp-tools /opt/venv /opt/venv
COPY --from=esp-tools /opt/esp-gdb /opt/esp-gdb
ENV PATH="/opt/venv/bin:/opt/esp-gdb/xtensa-esp-elf-gdb/bin:/opt/esp-gdb/riscv32-esp-elf-gdb/bin:${PATH}"
ENV ESP_COREDUMP_CMD=/opt/venv/bin/esp-coredump
ENV ESP_COREDUMP_XTENSA_GDB=/opt/esp-gdb/xtensa-esp-elf-gdb/bin/xtensa-esp32-elf-gdb
ENV ESP_COREDUMP_RISCV_GDB=/opt/esp-gdb/riscv32-esp-elf-gdb/bin/riscv32-esp-elf-gdb

# Copy only what the server reads, each file once: the rest of dist/ (the swagger build with a second copy
# of the API assets, library builds) is build output.
COPY --from=builder /app/dist/apps/frontend /app/dist/apps/frontend
COPY --from=builder /app/docs docs
# The API as built, with its production node_modules installed.
COPY --from=builder /app/deploy/api /app/dist/apps/api

# Operator command to show or change the main secret (docs/en/settings/security.md).
# Plain Node script; placed inside the API package so it resolves pg (and better-sqlite3, kept for the one-time SQLite import) from the API's node_modules.
COPY --from=builder /app/apps/api/scripts/main-secret.mjs /app/dist/apps/api/scripts/main-secret.mjs
# Operator command for a user locked out of two-factor sign-in when no administrator can help (ATT-1471).
COPY --from=builder /app/apps/api/scripts/recover-two-factor.mjs /app/dist/apps/api/scripts/recover-two-factor.mjs
COPY --from=builder /app/apps/api/scripts/lib/database-provider.mjs /app/apps/api/scripts/lib/main-secret.mjs /app/apps/api/scripts/lib/convert-secrets.mjs /app/dist/apps/api/scripts/lib/

# Large controller assets are server-owned, never embedded in the 50 MiB npm
# plugin package. Missing/mismatched assets fail the server image build.
COPY --from=builder --chown=appuser:appuser /app/apps/plugins/wago/runtime-assets/cc100-build /app/share/cc100-runtime
RUN gosu appuser node -e "const fs=require('fs'),crypto=require('crypto'),p='/app/share/cc100-runtime/',r=JSON.parse(fs.readFileSync(p+'release.json'));const b=fs.readFileSync(p+'wago-cc100-runtime.tar');if(r.schemaVersion!==1 || b.length!==r.bundleBytes || crypto.createHash('sha256').update(b).digest('hex')!==r.bundleSha256) throw new Error('Invalid build-owned CC100 assets');"
ENV WAGO_CC100_BUILD_ASSETS_PATH=/app/share/cc100-runtime

# Bundle sidecar configs (Prometheus rules, Grafana provisioning, dashboards)
# so they can be copied into shared volumes by a monitoring-init container.
COPY --from=builder /app/monitoring /app/share/monitoring

# Commit the image was built from, shown on the About page (version.service)
ARG COMMIT_SHA=
ENV COMMIT_SHA=${COMMIT_SHA}
# Plugin release channel (`latest` or `next`). Only the nightly image sets it; blank keeps the host default `latest`.
ARG ATTRACCESS_PLUGIN_CHANNEL=
ENV ATTRACCESS_PLUGIN_CHANNEL=${ATTRACCESS_PLUGIN_CHANNEL}

# Set environment variable to tell API about frontend location
ENV NODE_ENV=production
ENV STATIC_FRONTEND_FILE_PATH=/app/dist/apps/frontend

# Set environment variable to tell API about docs location
ENV STATIC_DOCS_FILE_PATH=/app/docs

# Set environment variable to tell API about plugins location
RUN mkdir -p /app/storage/plugins
ENV STORAGE_ROOT=/app/storage
ENV PLUGIN_DIR=/app/storage/plugins

# Fail the build if the slim image lacks something the server needs.
COPY scripts/checks/verify-server-image.mjs /tmp/verify-server-image.mjs
RUN gosu appuser node /tmp/verify-server-image.mjs && rm /tmp/verify-server-image.mjs

# Back to app root for consistent starting dir
WORKDIR /app

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# Expose the API port
EXPOSE 3000

# Entrypoint runs as root to chown empty storage on first run, then drops to appuser
ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "dist/apps/api/main.js"]
