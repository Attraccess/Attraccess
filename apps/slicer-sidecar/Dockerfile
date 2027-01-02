# check=skip=SecretsUsedInArgOrEnv
# The slicer sidecar image. Build it from the repository root:
#   docker build -f apps/slicer-sidecar/Dockerfile -t attraccess/slicer-sidecar:local .
# or `pnpm nx run slicer-sidecar:docker-build`.
#
# It ships the esbuild bundle, OrcaSlicer's unmodified AppImage (a separate program, run as a command; AGPL-3.0) and
# the JSON profiles of the same version from OrcaSlicer's source. The sidecar keeps nothing on disk (no volume).
ARG NODE_VERSION=26.15.1
# Raise these together: version, both AppImage checksums and the commit the tag names.
ARG ORCA_VERSION=2.5.4
ARG ORCA_SHA256_AMD64=aea86c5739040cec064a9e39b60ed3ac2eaa9e8955d2f5a72a2dc021cb91f594
ARG ORCA_SHA256_ARM64=e776090e702561546c2efb37f87de89622e966005c461285238417a09b072ec1
ARG ORCA_COMMIT=74449c731fb5ebcbb13dd950aa2016feef83a76c

FROM node:${NODE_VERSION}-trixie AS node

# The bundle and the profiles do not depend on the target platform: these stages run natively when cross-building
# (BuildKit is needed; no stack builds this image with the classic builder).
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-trixie AS builder
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches/ patches/
RUN npm install -g corepack@0.37.0 && corepack enable && pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ARG VERSION=
RUN SIDECAR_VERSION="${VERSION}" node apps/slicer-sidecar/scripts/build.mjs

FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-trixie AS profiles
ARG ORCA_VERSION
ARG ORCA_COMMIT
# 2.5.x ships its profiles in a binary format inside the AppImage; the JSON is only in the source tree.
RUN git clone --quiet --depth 1 --filter=blob:none --sparse --branch "v${ORCA_VERSION}" \
      https://github.com/OrcaSlicer/OrcaSlicer.git /src && \
    test "$(git -C /src rev-parse HEAD)" = "${ORCA_COMMIT}" && \
    git -C /src sparse-checkout set resources/profiles

FROM ubuntu:24.04 AS orca
ARG ORCA_VERSION
ARG ORCA_SHA256_AMD64
ARG ORCA_SHA256_ARM64
ARG TARGETARCH
# The `dd` clears the AppImage mark in the ELF header: with it, an emulated (QEMU) build refuses to run the file.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && \
    case "${TARGETARCH:-$(dpkg --print-architecture)}" in \
      amd64) asset="OrcaSlicer_Linux_AppImage_Ubuntu2404_V${ORCA_VERSION}.AppImage"; sum="${ORCA_SHA256_AMD64}" ;; \
      arm64) asset="OrcaSlicer_Linux_AppImage_Ubuntu2404_aarch64_V${ORCA_VERSION}.AppImage"; sum="${ORCA_SHA256_ARM64}" ;; \
      *) echo "Unsupported architecture" >&2; exit 1 ;; \
    esac && \
    curl -fsSL --retry 3 -o /tmp/orca.AppImage \
      "https://github.com/OrcaSlicer/OrcaSlicer/releases/download/v${ORCA_VERSION}/${asset}" && \
    echo "${sum}  /tmp/orca.AppImage" | sha256sum -c - && \
    dd if=/dev/zero of=/tmp/orca.AppImage bs=1 seek=8 count=3 conv=notrunc status=none && \
    chmod +x /tmp/orca.AppImage && cd /tmp && ./orca.AppImage --appimage-extract > /dev/null && \
    mv squashfs-root /opt/orca && chmod -R a+rX,go-w /opt/orca && \
    rm -rf /opt/orca/resources/hms /opt/orca/resources/web /opt/orca/resources/handy_models /opt/orca/resources/calib

FROM ubuntu:24.04
ARG ORCA_VERSION
ARG ORCA_COMMIT
# CI passes the current week, so a cached layer does not keep old packages.
ARG OS_PATCH_WEEK=
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends ca-certificates libatomic1 \
      libegl-mesa0 libegl1 libgl1 libgl1-mesa-dri libglx-mesa0 libgstreamer-plugins-base1.0-0 libgstreamer1.0-0 \
      libgtk-3-0t64 libmspack0t64 libopengl0 libosmesa6 libpangoft2-1.0-0 libsecret-1-0 libsm6 libsoup-3.0-0 \
      libwebkit2gtk-4.1-0 && \
    rm -rf /var/lib/apt/lists/*
RUN groupadd -g 10001 sidecar && useradd -u 10001 -g 10001 -M -d /tmp -s /usr/sbin/nologin sidecar

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=orca /opt/orca /opt/orca
COPY --from=profiles /src/resources/profiles /opt/profiles
# OrcaSlicer's licence and where its source is (AGPL-3.0).
COPY --from=profiles /src/LICENSE.txt /usr/share/doc/orcaslicer/LICENSE.txt
RUN printf 'OrcaSlicer %s (AGPL-3.0, see LICENSE.txt), unmodified.\nSource: https://github.com/OrcaSlicer/OrcaSlicer/tree/%s\nThe profiles in /opt/profiles are taken from the same source.\n' \
      "${ORCA_VERSION}" "${ORCA_COMMIT}" > /usr/share/doc/orcaslicer/SOURCE
WORKDIR /app
COPY --from=builder /app/dist/apps/slicer-sidecar /app

# Without a token the sidecar idles with one log line. Behind a non-loopback bind it serves HTTPS with the certificate
# derived from the token.
ENV NODE_ENV=production \
    SLICER_SIDECAR_BIND_HOST=0.0.0.0 \
    SLICER_SIDECAR_ALLOWED_HOSTS=slicer-sidecar \
    SLICER_SIDECAR_PORT=8582 \
    SLICER_SIDECAR_IDLE_WITHOUT_TOKEN=true \
    SLICER_ORCA_PATH=/opt/orca/AppRun \
    SLICER_PROFILES_DIR=/opt/profiles \
    SLICER_ORCA_VERSION=${ORCA_VERSION}

ARG VERSION=
ARG COMMIT_SHA=
LABEL org.opencontainers.image.title="Attraccess slicer sidecar" \
      org.opencontainers.image.description="OrcaSlicer sidecar for the Attraccess 3D Printers plugin" \
      org.opencontainers.image.source="https://github.com/Attraccess/Attraccess" \
      org.opencontainers.image.licenses="AGPL-3.0" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${COMMIT_SHA}"

USER sidecar
HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD ["node", "/app/healthcheck.js"]
STOPSIGNAL SIGTERM
CMD ["node", "/app/main.js"]
