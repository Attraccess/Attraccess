# Node 24 and later publish no linux/arm/v7 image; compile the TypeScript on the
# Buildx host architecture and run the platform-neutral output on Node 22 ARMv7.
ARG NODE_VERSION=26.15.1
ARG BUILDPLATFORM
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /workspace
COPY . .
# Node 25 and later no longer bundle Corepack. The esbuild bundle needs no native addon, so skip install
# scripts: better-sqlite3 would otherwise download a prebuilt binary or fall back to node-gyp.
RUN npm install -g corepack@0.37.0 && corepack enable && pnpm install --frozen-lockfile --ignore-scripts && pnpm nx run plugin-wago:build-cc100-runtime

FROM node:22.24.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# Debian security fixes published after the base image; nothing runs npm.
RUN apt-get update && apt-get upgrade -y && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
    && useradd --system --uid 10001 runtime && mkdir -p /var/lib/attraccess-wago
COPY --from=build /workspace/dist/apps/wago-cc100-runtime ./
COPY --from=build /workspace/apps/plugins/wago/cc100-runtime/manifest.json ./manifest.json
RUN chown -R runtime:runtime /app /var/lib/attraccess-wago
USER runtime
VOLUME ["/var/lib/attraccess-wago"]
CMD ["node", "main.cjs"]
