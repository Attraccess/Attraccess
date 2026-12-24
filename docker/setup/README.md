# Setup service of the balena stack

The first service of `docker-compose.balena.yml`. It creates the main secret of the device, derives the password of
every other service from it, applies the passwords to servers that already have data, and updates devices of earlier
releases. It runs on every start and stays as an idle process afterwards. Outside the balena stack nothing uses it.

User documentation: `docs/en/installation/balena-setup.md` and `balena-update.md`.

## Volumes

| Volume            | Content                                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| `main-secret`     | `main-secret`, `previous-secrets.json`, `previous-settings.json`: the folder of the API's `MAIN_SECRET_DIR` |
| `service-secrets` | One folder per service with the values in use on this device. Not part of the backup                        |
| data volumes      | Mounted below `/volumes`, to see whether the device has data and to change logins that are stored in a file |

A folder in `service-secrets` holds:

- `env`: lines `export NAME='value'`, read by the start command of the service. `backup` and the operator commands of the
  API read the same file, because a terminal in a container does not have the variables of the start command.
- `inputs`: the hash of the device variables the values were made from. The start command of the service hashes the same
  variables and waits until both are equal, so no service starts with values that belong to other variables. The list of
  names is `SERVICE_VARIABLES` in `lib/values.mjs`; `scripts/checks/balena-setup-gate.mjs` compares it with the compose file.
- `setup/state.json`: the database password in use, the last used backup password, and fingerprints of variables an
  update replaced. It exists before PostgreSQL creates its files, so data without it means an earlier release.

To make every service wait for a new setup, delete the `inputs` files and restart (`restore` of the backup service and
`main-secret.mjs change` do that).

## Order of a start

1. Decide, without changing anything: required variables of a new device, invalid or example values, a missing main
   secret, a device that still uses SQLite. A problem stops here with a message; the container tries again.
2. Read or create the main secret. A device that has had one never gets a new one.
3. Database: find the password that works, keep a dump in `backup-state/before-update` (updates only), set the new one.
4. Grafana, Nginx Proxy Manager and Zigbee2MQTT: change the login in their files while they still wait. A service whose
   file cannot be changed gets no values; the others start, and the setup tries again.
5. MQTT servers in Attraccess that use the RabbitMQ administrator of this device get its new password.
6. Write the state and release the services. RabbitMQ changes its own password through `keep-password.sh`.
7. Check every login. Problems are logged and never stop Attraccess.

Every step may run again. After a power loss the next start finds the same main secret and finishes the rest.

A device that went back to its earlier release (the operator restored the old password and data, `balena-update.md`)
still has the state of this setup. Step 1 recognises it by the database and forgets that state, so the start is an
update again. The main secret stays.

## Rules

- No secret in a log, on a command line or in an error message. Nginx Proxy Manager logs `INITIAL_ADMIN_PASSWORD`, so it
  never gets it: the setup creates the first user through the API.
- The labels in `lib/values.mjs` are fixed. Another label means another password on every device.
- An administrator that no longer exists is reported and never created again. When a variable names a new one, the default
  administrator (`admin`, `admin@attraccess.org`) becomes that user. Every other administrator that still has an earlier
  password gets the new one too.

## Tests

`node --test docker/setup/*.test.mjs` (part of the root `test` target).
