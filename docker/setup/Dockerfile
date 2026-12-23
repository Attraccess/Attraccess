# First service of the balena stack (docker-compose.balena.yml, `setup`): creates the main secret of the device and
# hands every other service its password. See README.md. Build context: the repository root.
ARG NODE_VERSION=26.15.1
FROM node:${NODE_VERSION}-alpine

# postgresql18-client matches the postgres:18 server image (psql, pg_dump); apache2-utils ships htpasswd (bcrypt).
# The upgrade picks up Alpine security fixes published after the base image; nothing runs npm.
RUN apk upgrade --no-cache && apk add --no-cache postgresql18-client apache2-utils tzdata && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Same layout as the repository: the setup uses the main secret module of the API.
WORKDIR /app
COPY apps/api/scripts/lib/main-secret.mjs /app/apps/api/scripts/lib/main-secret.mjs
COPY docker/setup/entrypoint.sh docker/setup/setup.mjs /app/docker/setup/
COPY docker/setup/lib/ /app/docker/setup/lib/
RUN chmod 0755 /app/docker/setup/entrypoint.sh

ENTRYPOINT ["/app/docker/setup/entrypoint.sh"]
