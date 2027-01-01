# Node 24 and later publish no linux/arm/v7 image; compile the TypeScript on the
# Buildx host architecture and run the platform-neutral output on Node 22 ARMv7.
ARG NODE_VERSION=26.15.1
ARG BUILDPLATFORM
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /workspace
COPY . .
# Node 25 and later no longer bundle Corepack. The esbuild bundle needs no native addon, so skip install
# scripts.
RUN npm install -g corepack@0.37.0 && corepack enable && pnpm install --frozen-lockfile --ignore-scripts && pnpm nx run plugin-wago:build-cc100-runtime

FROM node:22.24.0-bookworm-slim AS base
# Debian security fixes published after the base image.
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends python3 binutils libatomic1 \
    && useradd --system --uid 10001 runtime

# A controller unpacks about 2.5 MB per second, so the image holds only what the runtime opens: Node.js, the Python
# modules of its two I/O helpers (src/io/shared-memory.ts, src/modbus/transport/serial.ts), their libraries and a
# shell. The package database and copyright files name exactly these packages, for scanners and licenses. The library
# paths follow the platform, because the image scan builds this for amd64.
FROM base AS runtime
RUN set -eu; mkdir /out; cd /; \
    multiarch=$(python3 -c 'import sys; print(sys.implementation._multiarch)'); lib=/usr/lib/$multiarch; \
    loader=$(ldd /usr/bin/dash | awk '$1 ~ "/ld-linux" { print $1 }'); test -n "$loader"; \
    strip --strip-unneeded /usr/local/bin/node; \
    python3 -c 'import fcntl,mmap,os,select,sys,termios,time,traceback; print("\n".join(sorted({m.__file__ for m in sys.modules.values() if getattr(m, "__file__", None)})))' > /modules; \
    cp -a --parents /bin /lib* /sbin /usr/bin/sh /usr/bin/dash /usr/bin/python3 /usr/bin/python3.11 /usr/local/bin/node \
      "/usr$loader" "$lib/${loader##*/}" /usr/lib/locale/C.utf8 /usr/lib/os-release /usr/local/LICENSE \
      /etc/passwd /etc/group /etc/nsswitch.conf /etc/os-release /etc/debian_version /etc/python3.11 $(cat /modules) /out; \
    for name in libc.so.6 libm.so.6 libdl.so.2 libpthread.so.0 libgcc_s.so.1 libstdc++.so.6 libatomic.so.1 libz.so.1 libexpat.so.1; do \
      path=$(readlink -e $lib/$name || readlink -e /lib/$multiarch/$name); install -D "$path" /out$lib/$name; \
    done; \
    packages='base-files dash gcc-12-base libatomic1 libc-bin libc6 libexpat1 libgcc-s1 libpython3.11-minimal libpython3.11-stdlib libstdc++6 python3-minimal python3.11-minimal zlib1g'; \
    mkdir -p /out/var/lib/dpkg /out/tmp /out/proc /out/app /out/var/lib/attraccess-wago; chmod 1777 /out/tmp; \
    dpkg-query -s $packages > /out/var/lib/dpkg/status; \
    for package in $packages; do cp --parents -L /usr/share/doc/$package/copyright /out; done; \
    chroot /out node -e 'require("node:tls").createSecureContext()'; \
    chroot /out python3 -c 'import fcntl,mmap,os,select,sys,termios,time'
COPY --from=build /workspace/dist/apps/wago-cc100-runtime /out/app
COPY --from=build /workspace/apps/plugins/wago/cc100-runtime/manifest.json /out/app/manifest.json
RUN chown -R runtime:runtime /out/app /out/var/lib/attraccess-wago

FROM scratch
COPY --from=runtime /out /
WORKDIR /app
ENV PATH=/usr/local/bin:/usr/bin:/bin NODE_ENV=production
USER runtime
VOLUME ["/var/lib/attraccess-wago"]
CMD ["node", "main.cjs"]
