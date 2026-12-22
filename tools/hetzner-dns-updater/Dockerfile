ARG NODE_VERSION=26.15.1
FROM node:${NODE_VERSION}-alpine

# Alpine security fixes published after the base image; nothing runs npm.
RUN apk upgrade --no-cache && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create unprivileged user for runtime
RUN addgroup -S appuser && adduser -S -G appuser -h /app appuser

WORKDIR /app

# Copy maintained script modules (Node 26+ supplies fetch).
COPY *.js /usr/local/bin/

RUN chown appuser:appuser /usr/local/bin/update-hetzner.js

ENV HETZNER_RECORD_NAME="@" \
    HETZNER_TTL="300" \
    HETZNER_INTERVAL_SECONDS="900"

USER appuser

CMD ["node", "/usr/local/bin/update-hetzner.js"]


