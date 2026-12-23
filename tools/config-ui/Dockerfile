ARG NODE_VERSION=26.15.1
FROM node:${NODE_VERSION}-alpine

# The upgrade picks up Alpine security fixes published after the base image; nothing runs npm.
RUN apk upgrade --no-cache && apk add --no-cache dnsmasq procps && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /app

RUN mkdir -p /data /etc/dnsmasq.d /etc/prometheus \
    && echo 'conf-dir=/etc/dnsmasq.d/,*.conf' > /etc/dnsmasq.conf

COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

COPY server.js /app/
COPY modules/ /app/modules/
COPY public/ /app/public/
COPY bin/ /app/bin/
RUN chmod +x /app/bin/attraccess-passwords.js \
    && ln -s /app/bin/attraccess-passwords.js /usr/local/bin/attraccess-passwords

EXPOSE 53/udp
EXPOSE 53/tcp
EXPOSE 5380

ENTRYPOINT ["/entrypoint.sh"]
