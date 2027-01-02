/**
 * The scripts that put a runtime on a controller: the setup's installation, and the switch that updates and connection
 * changes run. The controller goes back by itself when a switch fails (see `scripts/switch.sh`).
 */
import { CC100_DIGITAL_PROFILE_ID, type Cc100HardwareProfile } from '../../shared/hardware-profile';
import {
  hardwareOwnership,
  rootValue,
  wagoHardwareDeploymentDockerArgs,
  wagoHardwareDeploymentPreflightScript,
} from '../host/hardware-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import { boundedDocker, runtimeUpdateCapacityPreflightScript } from '../runtime/install';
import stageShell from '../scripts/stage.sh';
import switchShell from '../scripts/switch.sh';
import { fillShell } from '../shell-template';
import { shellQuote } from '../ssh/quote';

export const SWITCH_DIRECTORY = '/var/lib/attraccess-wago-switch';

export interface RuntimeBundle {
  /** The digest-pinned name inside the bundle. */
  image: string;
  bytes: number;
  digest: string;
}

/** Environment lines of the MQTT connection. A change replaces all of them. */
export const CONNECTION_VARIABLES = [
  'WAGO_MQTT_URL',
  'WAGO_MQTT_USERNAME',
  'WAGO_MQTT_PASSWORD',
  'WAGO_MQTT_TLS_INSECURE',
  'WAGO_MQTT_TLS_SERVERNAME',
  'WAGO_MQTT_USE_ENV_CREDENTIALS',
  'NODE_EXTRA_CA_CERTS',
];

export interface ConnectionSettings {
  /** Lines that replace every `CONNECTION_VARIABLES` line of the running container. */
  environment: string[];
  /** The private CA to trust, or null when none is needed. */
  caPem: string | null;
  /**
   * Lines the old runtime needs to log in again after a failure: the server it stays on no longer accepts its old
   * password.
   */
  override?: string[];
}

/** Base64 keeps file contents out of shell parsing. */
const file = (content: string, target: string) =>
  `printf '%s' ${shellQuote(Buffer.from(content).toString('base64'))} | base64 -d > "${target}"\n`;

const lines = (values: string[]) => {
  if (values.some((line) => /[\r\n\0]/.test(line))) throw new Error('Invalid environment value');
  return `${values.join('\n')}\n`;
};

const paths = (testRoot: string) => `set -eu
umask 077
root=${rootValue(testRoot)}
config="$root/etc/attraccess-wago"
data="$root/var/lib/attraccess-wago"
state="$root${SWITCH_DIRECTORY}"
hook="$root/etc/rc.d/S99_zz_attraccess_wago"
fail() { echo "$*" >&2; exit 1; }
`;

/** `create.sh <image>`: the hardware checks, then the container. Also used after a reboot, so it grants the hardware. */
export function createContainerScript(profile: Cc100HardwareProfile, testRoot = ''): string {
  return `#!/bin/sh
${paths(testRoot)}image=$1
${boundedDocker()}
${hardwareOwnership()}
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
set --
if test -f "$config/runtime-ca.pem"; then set -- -v "$config/runtime-ca.pem:/var/lib/attraccess-wago/mqtt-ca.pem:ro"; fi
# Every start must pass the boot hook's checks, so Docker itself never restarts it.
timeout -k 5 60 docker --host unix:///var/run/docker.sock create --pull=never --name attraccess-wago --restart no --env-file "$config/runtime.env" ${wagoHardwareDeploymentDockerArgs(testRoot, profile)} -v "$data:/var/lib/attraccess-wago" "$@" "$image"
`;
}

/** The preparation leaves this in the private configuration once it has made the firmware's Docker usable. */
export const DOCKER_READY = 'docker-ready';

/** Waits until the setup's preparation, which runs at the same time, has made Docker usable. */
const awaitDocker = (testRoot: string) => `root=${rootValue(testRoot)}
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
`;

/**
 * Streams the bundle (the script's file) to the controller and loads its image. A switch checks storage and hardware
 * before the upload, as the old runtime keeps running then. The setup uploads while it still prepares the controller
 * (`awaitPreparation`), so it checks storage once Docker is usable and leaves the hardware to the first start.
 */
export function stageScript(
  bundle: RuntimeBundle,
  {
    profile = CC100_DIGITAL_PROFILE_ID,
    testRoot = '',
    awaitPreparation = false,
  }: { profile?: Cc100HardwareProfile; testRoot?: string; awaitPreparation?: boolean } = {},
): string {
  if (!Number.isSafeInteger(bundle.bytes) || bundle.bytes <= 0 || !/^[a-f0-9]{64}$/.test(bundle.digest))
    throw new Error('Invalid delivery metadata');
  if (!/^\S+@sha256:[a-f0-9]{64}$/i.test(bundle.image)) throw new Error('Runtime image must be digest-pinned');
  const capacity = runtimeUpdateCapacityPreflightScript(bundle.bytes, testRoot);
  const checks = awaitPreparation ? '' : `${capacity}\n${wagoHardwareDeploymentPreflightScript(testRoot, profile)}\n`;
  return `${checks}state=${rootValue(testRoot)}${SWITCH_DIRECTORY}
bytes=${bundle.bytes}
digest=${shellQuote(bundle.digest)}
reference=${shellQuote(bundle.image)}
${fillShell(stageShell, { AFTER_UPLOAD: awaitPreparation ? `${awaitDocker(testRoot)}${capacity}` : '' })}`;
}

/** The setup's installation of the staged image. The reset before it left nothing to go back to. */
export function installScript(
  { environment, caPem }: { environment: string; caPem: string | undefined },
  profile: Cc100HardwareProfile = CC100_DIGITAL_PROFILE_ID,
  testRoot = '',
): string {
  return `${paths(testRoot)}${wagoShellFilesystemGuard({ waitForLock: true })}
test -s "$state/image" || fail 'The runtime is not staged'
test -x "$hook" && test ! -L "$hook" || fail 'Controller preparation required'
docker() { timeout -k 5 60 docker --host unix:///var/run/docker.sock "$@"; }
rm -f "$config/runtime-enabled"
docker rm -f attraccess-wago >/dev/null 2>&1 || :
rm -rf "$data"
mkdir -m 0700 "$data"
chown 10001:10001 "$data"
rm -f "$config/runtime-ca.pem"
${caPem ? `${file(caPem, '$config/runtime-ca.pem')}chmod 0444 "$config/runtime-ca.pem"\n` : ''}${file(environment, '$config/runtime.env')}chmod 0600 "$config/runtime.env"
${file(createContainerScript(profile, testRoot), '$state/create.sh')}sh "$state/create.sh" "$(cat "$state/image")" >/dev/null
: > "$config/runtime-enabled"
chmod 0600 "$config/runtime-enabled"
exec 9>&-
# Started right after the checks of create.sh, so the boot hook only has to verify the running service once.
docker start attraccess-wago >/dev/null
"$hook" start </dev/null >/dev/null
rm -rf "$state"
`;
}

/** Starts the journal of a switch: the scripts the controller runs on its own, and the new boot hook. */
export function prepareSwitchScript(
  token: string,
  { profile, bootHook, testRoot = '' }: { profile: Cc100HardwareProfile; bootHook?: string; testRoot?: string },
): string {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid switch token');
  return `${paths(testRoot)}test ! -e "$state/phase" || test -f "$state/result" || fail 'The runtime is being replaced'
# What is needed to go back is still in that journal.
case $(cat "$state/result" 2>/dev/null) in
  restore-failed*)
    nohup sh "$state/switch.sh" recover </dev/null >/dev/null 2>&1 &
    fail 'The controller is still going back to its previous version. Try again in a few minutes.' ;;
esac
rm -rf "$state"
mkdir -p "$state/next"
chmod 0700 "$state"
printf '%s\\n' ${token} > "$state/token"
${file(switchShell, '$state/switch.sh')}${file(createContainerScript(profile, testRoot), '$state/create.sh')}${bootHook ? file(bootHook, '$state/next/hook') : ''}`;
}

/**
 * Starts the switch detached from this session. Without a staged image the running one is created again, with the new
 * connection settings.
 */
export function launchSwitchScript(token: string, connection?: ConnectionSettings, testRoot = ''): string {
  if (!/^[a-f0-9]{32}$/.test(token)) throw new Error('Invalid switch token');
  const settings = connection
    ? `keys=${shellQuote(CONNECTION_VARIABLES.join('|'))}
grep -Ev "^($keys)=" "$config/runtime.env" > "$state/next/runtime.env" || test "$?" = 1
printf '%s' ${shellQuote(Buffer.from(lines(connection.environment)).toString('base64'))} | base64 -d >> "$state/next/runtime.env"
${connection.caPem ? file(connection.caPem, '$state/next/runtime-ca.pem') : ': > "$state/next/no-ca"\n'}${connection.override ? file(lines(connection.override), '$state/override') : ''}`
    : `cp "$config/runtime.env" "$state/next/runtime.env"\n`;
  return `${paths(testRoot)}test "$(cat "$state/token")" = ${token} || fail 'Another change replaced this one'
timeout -k 5 45 docker --host unix:///var/run/docker.sock inspect --format '{{.Image}}' attraccess-wago > "$state/old-image"
test -s "$state/image" || cp "$state/old-image" "$state/image"
${settings}printf '%s\\n' staged > "$state/phase"
sync
detach=; if command -v setsid >/dev/null 2>&1; then detach=setsid; fi
nohup $detach sh "$state/switch.sh" run </dev/null >/dev/null 2>&1 &
waited=0
while test "$(cat "$state/phase")" = staged && test ! -f "$state/result"; do
  test "$waited" -lt 30 || fail 'The switch did not start'
  sleep 1
  waited=$((waited + 1))
done
`;
}

export function switchStatusScript(testRoot = ''): string {
  return `${paths(testRoot)}if test -f "$state/switch.sh"; then sh "$state/switch.sh" status; else echo idle; fi
`;
}

export type SwitchStatus =
  | { state: 'idle' }
  | { state: 'running' | 'done'; token: string }
  | { state: 'restored' | 'restore-failed'; reason: string; token: string };

export function parseSwitchStatus(output: string): SwitchStatus {
  const line = output.trim().split('\n').pop() ?? '';
  const plain = /^(running|done) ([a-f0-9]{32})$/.exec(line);
  if (plain) return { state: plain[1] as 'running' | 'done', token: plain[2] };
  const back = /^(restored|restore-failed) ([a-z-]+) ([a-f0-9]{32})$/.exec(line);
  if (back) return { state: back[1] as 'restored' | 'restore-failed', reason: back[2], token: back[3] };
  return { state: 'idle' };
}
