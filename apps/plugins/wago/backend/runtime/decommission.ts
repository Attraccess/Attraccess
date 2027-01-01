/**
 * Takes the runtime off a controller, for a new setup and for a removal. The IP address, Docker and the disabled
 * CODESYS runtime stay as they are. Idempotent: a removal that stopped part-way runs it again.
 */
import { WAGO_DOUT } from '../host/hardware-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import { shellQuote } from '../ssh/quote';
import { boundedDocker } from './install';

const RUNTIME_REPOSITORY = 'ghcr.io/attraccess/wago-cc100-runtime';

/** Matches `DECOMMISSION_MARKER` of the runtime: with it, a stopping runtime switches every output off. */
const DECOMMISSION_MARKER = 'decommission';

function header(testRoot: string): string {
  if (testRoot && (!testRoot.startsWith('/') || testRoot === '/' || /[\n']/.test(testRoot)))
    throw new Error('Test root must be an absolute isolated directory');
  return `set -eu
umask 077
root=${shellQuote(testRoot)}
fail() { echo "$*" >&2; exit 1; }`;
}

/**
 * Stops and removes the runtime container, its image, its state with the broker credentials and its boot hook. No
 * server takes over a removed controller, so every output is switched off, whatever its disconnect policy.
 */
export function runtimeRemovalScript(testRoot = ''): string {
  return `${header(testRoot)}
config="$root/etc/attraccess-wago"
data="$root/var/lib/attraccess-wago"
dout="$root${WAGO_DOUT}"
${wagoShellFilesystemGuard({ waitForLock: true })}
# The supervisor and every boot path start the runtime only while it is enabled.
rm -f "$config/runtime-enabled" "$root/etc/rc.d/S99_zz_attraccess_wago" "$root/etc/rc.d/S99_zy_attraccess_wago_switch"
# Read by the runtime when it is stopped below: it then switches every output off, onboard and Modbus, instead of
# applying the disconnect policies. The state directory belongs to the runtime, so the marker never follows a link.
if test -d "$data" && test ! -L "$data"; then
  rm -f "$data/${DECOMMISSION_MARKER}"
  (set -C; : > "$data/${DECOMMISSION_MARKER}") || fail 'The runtime could not be told to switch its outputs off'
fi
if command -v docker >/dev/null; then
  ${boundedDocker()}
  work=$(mktemp -d "$root/tmp/attraccess-wago-removal.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  docker container ls -a --no-trunc --format '{{.ID}} {{.Names}}' > "$work/containers" || fail 'Docker is unavailable'
  docker image ls --no-trunc --format '{{.Repository}} {{.ID}}' > "$work/repository-images" || fail 'Docker is unavailable'
  awk '$1 == "${RUNTIME_REPOSITORY}" { print $2 }' "$work/repository-images" > "$work/images"
  for id in $(awk '$2 == "attraccess-wago" || $2 == "attraccess-wago.previous" { print $1 }' "$work/containers"); do
    docker inspect --format '{{.Image}}' "$id" >> "$work/images"
    docker update --restart=no "$id" >/dev/null
    docker stop "$id" >/dev/null
    docker rm "$id" >/dev/null
  done
  docker container ls -a --no-trunc --format '{{.Names}}' > "$work/remaining" || fail 'Docker is unavailable'
  if grep -Eq '^attraccess-wago(\\.previous)?$' "$work/remaining"; then fail 'The runtime container still exists'; fi
  for image in $(sort -u "$work/images"); do
    docker image inspect "$image" >/dev/null 2>&1 || continue
    docker image rm -f "$image" >/dev/null || fail 'The runtime image could not be removed'
  done
fi
# Backstop for a runtime that ignores the marker (before 0.3.14): onboard DO1-DO4 off. Simulators have no register.
if test -f "$dout" && test -w "$dout"; then
  printf '0' > "$dout" || fail 'The onboard outputs could not be switched off'
fi
rm -rf "$data" "$root/var/lib"/attraccess-wago-* "$root/tmp/attraccess-wago-runtime.tar" "$config"
sync
printf 'OK\\n'
`;
}
