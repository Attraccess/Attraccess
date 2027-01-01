/**
 * Root scripts that undo commissioning when a controller is removed, so that another server can commission it with
 * the factory credentials. The IP address, Docker and the disabled CODESYS runtime stay as they are. Every script is
 * idempotent: a removal that stopped part-way runs all of them again.
 */
import { WAGO_DOUT } from '../host/hardware-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import { wagoShellStat } from '../host/shell/stat';
import { shellQuote } from '../ssh/quote';
import { boundedDocker } from './install';

export const WAGO_STOCK_ROOT_PASSWORD = 'wago';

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
rm -f "$config/runtime-enabled" "$root/etc/rc.d/S99_zz_attraccess_wago"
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

/** Removes the managed SSH account, helper, sudo rule, keys and recovery hooks. Needs the bootstrap SSH policy. */
export function managementRemovalScript(token: string, testRoot = ''): string {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid management token');
  return `${header(testRoot)}
${wagoShellStat()}
base="$root/etc/attraccess-wago-management"
if test ! -e "$base" && test ! -L "$base"; then printf 'OK\\n'; exit 0; fi
test -d "$base" && test ! -L "$base" && test "$(stat -c '%u:%g:%a' "$base")" = 0:0:700 || fail 'Unsafe management directory'
exec 7>"$base/access.lock"
timeout -k 5 30 flock 7 || fail 'Management access is busy'
if test -f "$base/token"; then test "$(cat "$base/token")" = ${shellQuote(token)} || fail 'Management belongs to another server'; fi
test ! -e "$base/cutover" || fail 'Bootstrap SSH is not restored yet'
rm -f "$root/etc/rc.d/S01_attraccess_recovery" "$root/etc/rc.d/S99_zy_attraccess_recovery"
rm -f "$root/etc/sudoers.d/attraccess-wago" "$root/usr/sbin/attraccess-wago-management"
# Only an account Attraccess created is deleted.
if test -f "$base/owned-account"; then
  if id attraccess >/dev/null 2>&1; then
    if command -v userdel >/dev/null; then userdel attraccess; else deluser attraccess; fi
  fi
  if awk -F: '$1 == "attraccess" {found=1} END {exit !found}' "$root/etc/group"; then
    if command -v groupdel >/dev/null; then groupdel attraccess; else delgroup attraccess; fi
  fi
  rm -rf "$root/home/attraccess"
fi
# Last: until here a repeated run still finds the ownership receipt.
rm -rf "$base"
sync
printf 'OK\\n'
`;
}

/** Sets the factory root password, so the next server can commission the controller. */
export function stockRootPasswordScript(): string {
  return `set -eu
printf '%s\\n%s\\n' ${shellQuote(WAGO_STOCK_ROOT_PASSWORD)} ${shellQuote(WAGO_STOCK_ROOT_PASSWORD)} | passwd root >/dev/null 2>&1
sync
printf 'OK\\n'
`;
}

/** Read-only proof that nothing of the commissioning is left. */
export function decommissionVerificationScript(testRoot = ''): string {
  return `${header(testRoot)}
for path in "$root/etc/attraccess-wago" "$root/etc/attraccess-wago-management" "$root/var/lib/attraccess-wago" \\
  "$root/etc/rc.d/S99_zz_attraccess_wago" "$root/etc/sudoers.d/attraccess-wago" "$root/usr/sbin/attraccess-wago-management"; do
  test ! -e "$path" && test ! -L "$path" || fail "Still present: $path"
done
printf 'OK\\n'
`;
}
