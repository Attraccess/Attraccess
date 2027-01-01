/**
 * Runtime delivery of the setup over SSH: stage the runtime bundle, then start it with an enrollment issued afterwards.
 * The setup's reset ran before, so there is no earlier runtime, journal or configuration to keep.
 */
import { CC100_DIGITAL_PROFILE_ID, type Cc100HardwareProfile } from '../../shared/hardware-profile';
import { shellQuote } from '../ssh/quote';
import { wagoHardwareDeploymentDockerArgs, wagoHardwareDeploymentPreflightScript } from '../host/hardware-deployment';
import { boundedDocker, preamble, runtimeBundlePreflightScript } from './install';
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

/**
 * First delivery step, one SSH stdin stream under the shared flock: receive and verify the bundle and load its image.
 * It writes no runtime configuration and starts nothing, so no enrollment credential is needed (or aging) yet.
 */
export function runtimeBundleStageScript(
  image: string,
  bytes: number,
  digest: string,
  token: string,
  testRoot = '',
  profile: Cc100HardwareProfile = CC100_DIGITAL_PROFILE_ID,
): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || !/^[a-f0-9]{64}$/.test(digest))
    throw new Error('Invalid delivery metadata');
  assertDelivery(image, token);
  return `${runtimeBundlePreflightScript(bytes, testRoot, profile)}
${preamble(testRoot)}
test ! -e "$tx" && test ! -e "$cleanup" && test ! -e "$acceptedCleanup" || fail 'Recovery or acceptance required before delivery'
test ! -e "$config/delivery" && test ! -L "$config/delivery" || fail 'Delivery journal exists; explicit recovery required'
stage=$(mktemp -d "$config/delivery-stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 130' HUP INT TERM
printf '%s\\n' ${shellQuote(token)} > "$stage/token"
printf '%s\\n' receiving > "$stage/phase"
mv "$stage" "$config/delivery"
trap - EXIT HUP INT TERM
archive="$root/tmp/attraccess-wago-runtime.tar"
cat > "$config/delivery/bundle.tar"
test "$(wc -c < "$config/delivery/bundle.tar" | tr -d ' ')" = ${bytes} || fail 'Incomplete runtime upload'
printf '%s  %s\\n' ${shellQuote(digest)} "$config/delivery/bundle.tar" | sha256sum -c - >/dev/null
mv "$config/delivery/bundle.tar" "$archive"
bundle="$config/delivery/bundle"
mkdir "$bundle"
# Stream only the two expected members into regular files; never unpack archive
# paths, links, permissions or device nodes into the controller filesystem.
tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image-reference > "$bundle/image-reference"
test "$(cat "$bundle/image-reference")" = ${shellQuote(image)} || fail 'Runtime image reference mismatch'
tar --warning=no-timestamp --warning=no-unknown-keyword -xOf "$archive" image.tar > "$bundle/image.tar"
test -s "$bundle/image.tar" || fail 'Empty runtime image archive'
# FW31 takes over 45s to decompress/import even a cached runtime image. Give
# import its own bounded budget; ordinary Docker queries keep their short limit.
# Do not pipe docker load into sed: POSIX sh would hide a failing load exit code.
timeout -k 5 300 docker --host unix:///var/run/docker.sock load -i "$bundle/image.tar" > "$config/delivery/load-output" || fail 'Runtime image load failed or exceeded 300 seconds'
sed -n -e 's/^Loaded image: //p' -e 's/^Loaded image ID: //p' "$config/delivery/load-output" > "$config/delivery/loaded-image"
test "$(wc -l < "$config/delivery/loaded-image" | tr -d ' ')" = 1 || fail 'Expected exactly one loaded image'
docker image inspect "$(cat "$config/delivery/loaded-image")" >/dev/null
rm -rf "$bundle" "$archive"
printf '%s\\n' staged > "$config/delivery/phase"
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
  return `${preamble(testRoot, true)}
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
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
${boundedDocker()}
runtime_image=$(cat "$config/delivery/loaded-image")
test -n "$runtime_image"
docker image inspect "$runtime_image" >/dev/null
stage=$(mktemp -d "$root/var/lib/attraccess-wago-install-stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 130' HUP INT TERM
docker container ls -a --no-trunc --format '{{.ID}} {{.Names}}' > "$stage/containers"
awk '$2 == "attraccess-wago" || $2 == "attraccess-wago.previous" { print $1 }' "$stage/containers" > "$stage/old-id"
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
