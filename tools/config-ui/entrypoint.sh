#!/bin/sh
set -e

SECRETS_DIR="${SERVICE_SECRETS_DIR:-/service-secrets}"
# The variables the setup service used for our values. Must match the list in the setup service.
INPUTS='^(CONFIG_UI_PASSWORD|DNS_LOCAL_DOMAIN|ATTRACCESS_BASE_DOMAIN|HETZNER_RECORD_NAME|BACKUP_PASSWORD|INITIAL_ADMIN_EMAIL|INITIAL_ADMIN_PASSWORD)=.'

inputs_applied() {
  env | grep -E "$INPUTS" | LC_ALL=C sort | sha256sum | cmp -s - "$SECRETS_DIR/config-ui/inputs"
}

# Only stacks with a setup service mount this folder. Elsewhere the container environment is all there is.
if [ -d "$SECRETS_DIR" ]; then
  waited=0
  until inputs_applied; do
    if [ $((waited % 30)) -eq 0 ]; then
      echo "[config-ui] waiting for the setup service to provide the settings"
    fi
    sleep 1
    waited=$((waited + 1))
  done
  . "$SECRETS_DIR/config-ui/env"
fi

echo "[config-ui] starting"
exec node /app/server.js
