/**
 * Runtime delivery of the setup over SSH: stage the runtime bundle, then start it with an enrollment issued afterwards.
 * The setup's reset ran before, so there is no earlier runtime, journal or configuration to keep.
 */
import { CC100_DIGITAL_PROFILE_ID, type Cc100HardwareProfile } from '../../shared/hardware-profile';
import { shellQuote } from '../ssh/quote';
import { wagoHardwareDeploymentDockerArgs, wagoHardwareDeploymentPreflightScript } from '../host/hardware-deployment';
import { boundedDocker, preamble, runtimeBundleCapacityPreflightScript } from './install';
import { wagoRuntimeSupervisorLaunchShell } from './supervisor';

function assertDelivery(image: string, token: string): void {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid delivery metadata');
  if (!/^\S+@sha256:[a-f0-9]{64}$/i.test(image)) throw new Error('Runtime image must be digest-pinned');
}

/** Base64 keeps the delivered files out of shell parsing; `target` is replaced atomically. */
function deliveredFileShell(content: string, staged: string, target: string): string {
  return `printf '%s' ${shellQuote(Buffer.from(content).toString('base64'))} | base64 -d > "${staged}"
chmod 0600 "${staged}"
mv "${staged}" "${target}"`;
}

/** The preparation leaves this in the private configuration once it has made the firmware's Docker usable. */
export const DOCKER_READY = 'docker-ready';

/**
 * First delivery step: receives the bundle on stdin and verifies it, then loads its image. Docker already runs on most
 * controllers; otherwise the preparation, which runs at the same time, has to make it ready first. It touches no
 * hardware, writes no runtime configuration and starts nothing, so it needs neither the hardware gate nor the
 * controller lock, nor an enrollment credential yet. A reset removes the configuration and with it everything the
 * second step would accept.
 */
export function runtimeBundleStageScript(
  image: string,
  bytes: number,
  digest: string,
  token: string,
  testRoot = '',
): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/.test(digest))
    throw new Error('Invalid delivery metadata');
  assertDelivery(image, token);
  return `set -eu
umask 077
root=${shellQuote(testRoot.replace(/\/$/, ''))}
fail() { echo "$*" >&2; exit 1; }
archive="$root/tmp/attraccess-wago-runtime.tar"
(set -C; : > "$archive") 2>/dev/null || fail 'Another runtime upload exists'
trap 'rm -f "$archive"' EXIT
trap 'exit 130' HUP INT TERM
cat > "$archive"
test "$(wc -c < "$archive" | tr -d ' ')" = ${bytes} || fail 'Incomplete runtime upload'
printf '%s  %s\\n' ${shellQuote(digest)} "$archive" | sha256sum -c - >/dev/null
docker_usable() {
  test -f "$root/etc/attraccess-wago/${DOCKER_READY}" && return 0
  # The preparation has begun: it creates the lock file first, and this step never creates the configuration itself.
  test -f "$root/etc/attraccess-wago/install.lock" && test -x "$root/etc/rc.d/S99_docker" &&
    test "$(timeout -k 5 10 docker --host unix:///var/run/docker.sock version --format '{{.Server.Version}}' 2>/dev/null)" = 25.0.4
}
waited=0
until docker_usable; do
  test -f "$archive" && test "$waited" -lt 300 || fail 'The preparation did not finish'
  sleep 1
  waited=$((waited + 1))
done
${runtimeBundleCapacityPreflightScript(bytes, testRoot)}
${preamble(testRoot, { acquireLock: false, createConfiguration: false })}
test ! -e "$tx" && test ! -e "$cleanup" && test ! -e "$acceptedCleanup" || fail 'Recovery or acceptance required before delivery'
test ! -e "$config/delivery" && test ! -L "$config/delivery" || fail 'Delivery journal exists; explicit recovery required'
stage=$(mktemp -d "$config/delivery-stage.XXXXXX")
extractor=
trap 'test -z "$extractor" || kill "$extractor" 2>/dev/null || :; rm -rf "$stage" "$archive"' EXIT
printf '%s\\n' ${shellQuote(token)} > "$stage/token"
# Stream only the two expected members; never unpack archive paths, links,
# permissions or device nodes into the controller filesystem.
tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image-reference > "$stage/image-reference"
test "$(cat "$stage/image-reference")" = ${shellQuote(image)} || fail 'Runtime image reference mismatch'
# A FIFO avoids a second full archive. Check both processes: a failed tar must
# never be hidden by Docker successfully consuming a partial stream.
mkfifo -m 0600 "$stage/image.pipe"
timeout -k 5 300 tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image.tar > "$stage/image.pipe" &
extractor=$!
# Importing takes most of a minute. Give it its own bounded budget; ordinary Docker queries keep their short limit.
timeout -k 5 300 docker --host unix:///var/run/docker.sock load < "$stage/image.pipe" > "$stage/load-output" || fail 'Runtime image load failed or exceeded 300 seconds'
wait "$extractor" || fail 'Runtime image archive could not be read'
extractor=
sed -n -e 's/^Loaded image: //p' -e 's/^Loaded image ID: //p' "$stage/load-output" > "$stage/loaded-image"
test "$(wc -l < "$stage/loaded-image" | tr -d ' ')" = 1 || fail 'Expected exactly one loaded image'
docker image inspect "$(cat "$stage/loaded-image")" >/dev/null
rm -f "$stage/image.pipe"
printf '%s\\n' staged > "$stage/phase"
# Published complete or not at all.
mv "$stage" "$config/delivery"
`;
}

/** Second delivery step: write the runtime configuration, enrollment included, and install the staged image. */
export function runtimeBundleDeliveryScript(
  image: string,
  environment: string,
  caPem: string | undefined,
  token: string,
  testRoot = '',
  profile: Cc100HardwareProfile = CC100_DIGITAL_PROFILE_ID,
): string {
  assertDelivery(image, token);
  return `${preamble(testRoot, { waitForLock: true })}
test ! -e "$tx" && test ! -e "$cleanup" && test ! -e "$acceptedCleanup" || fail 'Recovery or acceptance required before delivery'
test -f "$config/delivery/token" && test ! -L "$config/delivery/token" &&
  test "$(cat "$config/delivery/token")" = ${shellQuote(token)} || fail 'No runtime delivery of this setup'
test "$(cat "$config/delivery/phase")" = staged || fail 'Runtime delivery is not staged'
remove_owned_container() {
  remove_id=$1
  docker update --restart=no "$remove_id" >/dev/null || return 1
  test "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$remove_id")" = no || return 1
  docker stop "$remove_id" >/dev/null || return 1
  test "$(docker inspect --format '{{.State.Running}}' "$remove_id")" = false || return 1
  docker rm "$remove_id" >/dev/null || return 1
  docker container ls -a --no-trunc --format '{{.ID}}' > "$tx/remaining-containers" || return 1
  grep -Fxq "$remove_id" "$tx/remaining-containers" && return 1
  test "$?" = 1 || return 1
}
rollback() {
  validate_snapshot || return 1
  touch "$tx/recovering" || return 1
  rm -f "$config/runtime-enabled" || return 1
  # Any failed Docker query is an error, never evidence of container absence.
  docker container ls -a --no-trunc --format '{{.ID}} {{.Names}}' > "$tx/containers" || return 1
  # Validate every recorded predecessor before removing any owned container; none is ever started again.
  for old_id in $(cat "$tx/old-id"); do
    old_name=$(awk -v id="$old_id" '$1 == id { print $2 }' "$tx/containers")
    case "$old_name" in
      ''|attraccess-wago|attraccess-wago.previous) ;;
      *) return 1 ;;
    esac
  done
  for owned_id in $(awk '$2 == "attraccess-wago" || $2 == "attraccess-wago.previous" { print $1 }' "$tx/containers"); do
    remove_owned_container "$owned_id" || return 1
  done
  rm -rf "$data" || return 1
  rm -f "$config/runtime.env" "$config/runtime-ca.pem" || return 1
  # Once renamed, even a partially deleted journal is cleanup-only. No retry
  # may interpret its remaining files as instructions to restore again.
  mv "$tx" "$cleanup" || return 1
  rm -rf "$cleanup" || return 1
}
test ! -L "$data" && test ! -L "$config/runtime.env" && test ! -L "$config/runtime-ca.pem" || fail 'Runtime paths must not be symlinks'
hook="$root/etc/rc.d/S99_zz_attraccess_wago"
test -x "$hook" && test ! -L "$hook" || fail 'Controller preparation required'
test "$(stat -c '%u:%g:%a:%h' "$hook")" = 0:0:700:1 || fail 'Unsafe controller boot hook'
command -v nohup >/dev/null || fail 'Runtime supervisor launch tool unavailable'
runtime_image=$(cat "$config/delivery/loaded-image")
test -n "$runtime_image"
docker image inspect "$runtime_image" >/dev/null
stage=$(mktemp -d "$root/var/lib/attraccess-wago-install-stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 130' HUP INT TERM
docker container ls -a --no-trunc --format '{{.ID}} {{.Names}}' > "$stage/containers"
awk '$2 == "attraccess-wago" || $2 == "attraccess-wago.previous" { print $1 }' "$stage/containers" > "$stage/old-id"
# Never discard an installed runtime the hardware gate would not let us replace. Without one there is nothing to
# protect yet, and the gate right before the first start below is enough: it takes ten seconds on a controller.
if test -s "$stage/old-id"; then
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
fi
${boundedDocker()}
printf '%s\\n' installing > "$config/delivery/phase"
mv "$stage" "$tx"
trap - EXIT HUP INT TERM
trap 'code=$?; trap - EXIT; if [ "$code" -ne 0 ]; then if ! rollback; then echo "Cleanup incomplete; recovery journal retained" >&2; fi; fi; exit "$code"' EXIT
trap 'trap - EXIT; echo "Interrupted; recovery journal retained" >&2; exit 130' HUP INT TERM
rm -f "$config/runtime-enabled"
for old_id in $(cat "$tx/old-id"); do
  remove_owned_container "$old_id" || fail 'Previous owned runtime containment failed'
done
rm -rf "$data"
mkdir -m 0700 "$data"
chown 10001:10001 "$data"
rm -f "$config/runtime-ca.pem"
${caPem ? `${deliveredFileShell(caPem, '$config/delivery/ca', '$config/runtime-ca.pem')}\nchmod 0444 "$config/runtime-ca.pem"` : ''}
${deliveredFileShell(environment, '$config/delivery/env', '$config/runtime.env')}
# The parent of the host CA is root-owned and private. A nested read-only bind
# prevents the runtime from unlinking/replacing trust via its writable data mount.
# This stable source survives acceptance.
set --
if [ -f "$config/runtime-ca.pem" ]; then
  set -- -v "$config/runtime-ca.pem:/var/lib/attraccess-wago/mqtt-ca.pem:ro"
fi
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
${boundedDocker()}
# Every subsequent start must pass the host gate again. Docker's own restart
# manager cannot run that gate and must never restart a physical I/O writer.
docker run -d --pull=never --name attraccess-wago --restart no --env-file "$config/runtime.env" ${wagoHardwareDeploymentDockerArgs(testRoot, profile)} -v "$data:/var/lib/attraccess-wago" "$@" "$runtime_image"
touch "$tx/started"
touch "$config/runtime-enabled"
${wagoRuntimeSupervisorLaunchShell()}
trap - EXIT HUP INT TERM
echo 'Runtime container started; readiness unverified; recovery journal retained'
rm -rf "$config/delivery"
`;
}
