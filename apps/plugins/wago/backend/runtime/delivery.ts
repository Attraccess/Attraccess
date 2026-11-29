/**
 * Commissioning delivery over SSH, built on the install transaction of `install.ts`: stage the runtime bundle, start
 * it with an enrollment issued afterwards, and replace an enrollment that expired.
 */
import { CC100_DIGITAL_PROFILE_ID, type Cc100HardwareProfile } from '../../shared/hardware-profile';
import { wagoRuntimeSupervisorLaunchShell } from './supervisor';
import {
  boundedDocker,
  installScript,
  preamble,
  quote,
  runtimeBundlePreflightScript,
  runtimeContainerStartShell,
  runtimeImageExtractShell,
  runtimeImageLoadShell,
  runtimeImageStorageShell,
} from './install';

function assertDeliveryToken(token: string): void {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid delivery metadata');
}

/** Base64 keeps the delivered files out of shell parsing; `target` is replaced atomically. */
function deliveredFileShell(content: string, staged: string, target: string): string {
  return `printf '%s' ${quote(Buffer.from(content).toString('base64'))} | base64 -d > "${staged}"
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
  assertDeliveryToken(token);
  if (!/^\S+@sha256:[a-f0-9]{64}$/i.test(image)) throw new Error('Runtime image must be digest-pinned');
  return `${runtimeBundlePreflightScript(bytes, testRoot, profile)}
${preamble(testRoot)}
test ! -e "$tx" && test ! -e "$cleanup" && test ! -e "$receipt" && test ! -e "$acceptedCleanup" && test ! -e "$config/runtime.env.next" && test ! -e "$config/runtime-ca.pem.next" || fail 'Recovery or acceptance required before delivery'
if [ -e "$config/docker-provision" ]; then
  test -f "$config/docker-provision/started" && test ! -e "$config/docker-provision/restored" || fail 'Docker provisioning recovery required'
  test "$(cat "$config/docker-provision/token")" = ${quote(token)} || fail 'Docker provisioning belongs to another delivery'
fi
test ! -e "$config/delivery" && test ! -L "$config/delivery" || fail 'Delivery journal exists; explicit recovery required'
stage=$(mktemp -d "$config/delivery-stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 130' HUP INT TERM
printf '%s\\n' ${quote(token)} > "$stage/token"
printf '%s\\n' receiving > "$stage/phase"
mv "$stage" "$config/delivery"
trap - EXIT HUP INT TERM
cat > "$config/delivery/bundle.tar"
test "$(wc -c < "$config/delivery/bundle.tar" | tr -d ' ')" = ${bytes} || fail 'Incomplete runtime upload'
printf '%s  %s\\n' ${quote(digest)} "$config/delivery/bundle.tar" | sha256sum -c - >/dev/null
mv "$config/delivery/bundle.tar" "$root/tmp/attraccess-wago-runtime.tar"
${boundedDocker()}
${runtimeImageExtractShell(image, '$config/delivery')}
if ${runtimeImageStorageShell('$config/delivery/bundle/image.tar', '$config/delivery')}; then
  ${runtimeImageLoadShell('$config/delivery')}
  rm -rf "$config/delivery/bundle" "$root/tmp/attraccess-wago-runtime.tar"
else
  # The installation then replaces the previous runtime first and loads from the retained bundle.
  echo 'Low Docker storage: the image is loaded after the previous runtime is removed' >&2
  rm -rf "$config/delivery/bundle"
fi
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
  assertDeliveryToken(token);
  return `${preamble(testRoot, false, true)}
test ! -e "$tx" && test ! -e "$cleanup" && test ! -e "$receipt" && test ! -e "$acceptedCleanup" && test ! -e "$config/runtime.env.next" && test ! -e "$config/runtime-ca.pem.next" || fail 'Recovery or acceptance required before delivery'
require_owner ${quote(token)}
test "$(cat "$config/delivery/phase")" = staged || fail 'Runtime delivery is not staged'
${deliveredFileShell(environment, '$config/delivery/env', '$config/runtime.env.next')}
${caPem ? deliveredFileShell(caPem, '$config/delivery/ca', '$config/runtime-ca.pem.next') : ''}
printf '%s\\n' installing > "$config/delivery/phase"
${installScript(image, testRoot, true, profile)}
rm -f "$root/tmp/attraccess-wago-runtime.tar"
rm -rf "$config/delivery"
`;
}

/**
 * Replaces the enrollment of a delivered, never claimed runtime: new environment, empty state, same installed image.
 * The installation journal stays open for the usual acceptance or recovery. Safe to run again after a failure.
 * `imageId` is the image the environment announces; the script refuses an installed image with another identity.
 */
export function runtimeEnrollmentRedeliveryScript(
  environment: string,
  caPem: string | undefined,
  token: string,
  imageId: string | undefined,
  testRoot = '',
  profile: Cc100HardwareProfile = CC100_DIGITAL_PROFILE_ID,
): string {
  assertDeliveryToken(token);
  if (imageId !== undefined && !/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error('Invalid delivery metadata');
  const imageCheck = imageId
    ? `test "$(docker image inspect --format '{{.Id}}' "$runtime_image")" = ${quote(imageId)} || fail 'The installed runtime image is not the current release'`
    : '';
  return `${preamble(testRoot, false, true)}
require_owner ${quote(token)}
test -d "$tx" && test ! -e "$tx/accepting" && test ! -e "$tx/recovering" || fail 'No open runtime installation to enrol again'
test -f "$tx/loaded-image" && test ! -L "$tx/loaded-image" || fail 'The installed runtime image is unknown'
runtime_image=$(cat "$tx/loaded-image")
docker image inspect "$runtime_image" >/dev/null || fail 'The installed runtime image is missing'
${imageCheck}
# A claimed runtime holds permanent credentials; replacing its state would orphan them.
if test -f "$data/state.json" && grep -q '"credentials"' "$data/state.json"; then fail 'The controller has already been claimed'; fi
rm -f "$config/runtime-enabled"
containers=$(docker container ls -a --no-trunc --filter 'name=^/attraccess-wago$' --format '{{.ID}}') || fail 'Cannot inspect Docker workloads'
for container in $containers; do remove_owned_container "$container" || fail 'Previous owned runtime containment failed'; done
rm -rf "$data"
mkdir -m 0700 "$data"
chown 10001:10001 "$data"
${deliveredFileShell(environment, '$config/runtime.env.next', '$config/runtime.env')}
${
  caPem
    ? `rm -f "$config/runtime-ca.pem"
${deliveredFileShell(caPem, '$config/runtime-ca.pem.next', '$config/runtime-ca.pem')}
chmod 0444 "$config/runtime-ca.pem"`
    : ''
}
${runtimeContainerStartShell(testRoot, profile)}
touch "$tx/started"
touch "$config/runtime-enabled"
${wagoRuntimeSupervisorLaunchShell()}
echo 'Runtime enrollment replaced; readiness unverified'
`;
}
