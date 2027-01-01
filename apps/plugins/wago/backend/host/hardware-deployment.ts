import type { Cc100HardwareProfile } from '../../shared/hardware-profile';
import {
  CC100_DIGITAL_PROFILE_ID,
  CC100_MODBUS_PROFILE_ID,
  CC100_SERIAL_HOST_PATH,
  CC100_SERIAL_PATH,
  isCc100HardwareProfile,
} from '../../shared/hardware-profile';
import { wagoCodesysClassificationShell } from './codesys-classification';
import { wagoCc100IdentityCheck } from './firmware-identity';
import { wagoHostIoGuardShell } from './host-io-guard';
import { wagoPrivilegeProbeShell } from './privilege-probe';
import { wagoSerialDeploymentPreflight } from './serial-deployment';
import { wagoShellStat } from './shell/stat';
import { shellQuote } from '../ssh/quote';

export const WAGO_DIN = '/sys/devices/platform/soc/44009000.spi/spi_master/spi0/spi0.0/din';

export const WAGO_DOUT = '/sys/kernel/dout_drv/DOUT_DATA';

/** RUN LED dies used for runtime status. Cosmetic: absent files are skipped, never fatal.
 * WAGO ledserverd keeps RUN at STATIC_OFF once CODESYS is disabled, so it does not compete.
 */
export const WAGO_RUN_LEDS = {
  green: '/sys/devices/platform/led/leds/run-green/brightness',
  red: '/sys/devices/platform/led/leds/run-red/brightness',
} as const;

/**
 * Selects the onboard I/O of this controller and sets `din`/`dout` for the checks. The 751-9301, 751-9401 and 751-9403
 * have the DIN/DOUT registers. The 751-9402 has neither: its terminals belong to an I/O coprocessor whose shared memory
 * FW31 and FW32 export as the UIO device named `UIO_SHM`. Then `wago_onboard_shm` (and `din`/`dout`) name that
 * character device, which the runtime opens read-write through WAGO's `/dev/ONBOARD_IO` link. Anything ambiguous
 * leaves the register paths, which fail as `missing-register`.
 */
export function wagoOnboardIoShell(): string {
  return `din="$root${WAGO_DIN}"
dout="$root${WAGO_DOUT}"
wago_onboard_shm=
if ! test -e "$din" && ! test -L "$din" && ! test -e "$dout" && ! test -L "$dout"; then
  for wago_uio in "$root"/sys/class/uio/uio[0-9]*; do
    test -f "$wago_uio/name" && test "$(cat "$wago_uio/name" 2>/dev/null)" = UIO_SHM || continue
    wago_uio_device="$root/dev/\${wago_uio##*/}"
    test -c "$wago_uio_device" && test ! -L "$wago_uio_device" || continue
    test -z "$wago_onboard_shm" || { wago_onboard_shm=ambiguous; break; }
    wago_onboard_shm=$wago_uio_device
  done
  test "$wago_onboard_shm" != ambiguous || wago_onboard_shm=
  # Docker resolves WAGO's udev link at every start, so a renumbered UIO device still reaches the I/O block.
  if test -n "$wago_onboard_shm" && test -L "$root/dev/ONBOARD_IO" &&
    test "$(readlink -f "$root/dev/ONBOARD_IO")" = "$(readlink -f "$wago_onboard_shm")"; then
    din=$wago_onboard_shm; dout=$wago_onboard_shm
  else
    wago_onboard_shm=
  fi
fi
wago_onboard_registers=
test -n "$wago_onboard_shm" || wago_onboard_registers=1`;
}

/** Narrow ownership is reapplied to volatile sysfs files on every controller boot. */
export function codesysStopped(): string {
  return `
${wagoCodesysClassificationShell()}
codesys_state=$(wago_codesys_classify) || fail 'Cannot verify CODESYS stopped'
case "$codesys_state" in inactive) ;; active) fail 'codesys-active' ;; *) fail 'Cannot verify CODESYS stopped' ;; esac
`;
}

export function codesysDisabled(): string {
  return `${codesysStopped()}
test -f "$root/etc/specific/rtsversion" && test ! -L "$root/etc/specific/rtsversion" &&
  test "$(cat "$root/etc/specific/rtsversion")" = 0 &&
  test ! -e "$root/etc/rc.d/S98_runtime" && test ! -L "$root/etc/rc.d/S98_runtime" || fail 'codesys-boot-enabled'
for entry in "$root/etc/rc.d/"*; do
  test -e "$entry" || test ! -L "$entry" || fail 'Invalid enabled boot entry'
done
# One process for all entries: the firmware has seventy, and a process each took a second.
boot_targets=$(
  set --
  for entry in "$root/etc/rc.d/"*; do if test -e "$entry"; then set -- "$@" "$entry"; fi; done
  test "$#" = 0 || realpath "$@"
) || fail 'Cannot inspect enabled boot entry'
while IFS= read -r target; do
  case "$target" in */init.d/runtime|*/codesys3|*/plclinux_rt|*/rtswrapper) fail 'codesys-boot-enabled' ;; esac
done <<EOF_BOOT_TARGETS
$boot_targets
EOF_BOOT_TARGETS
`;
}

export function hardwareOwnership(): string {
  return `${codesysDisabled()}
${wagoHostIoGuardShell()}
${wagoOnboardIoShell()}
wago_host_io_guard allow-owned || fail "$host_io_guard_reason"
if test -n "$wago_onboard_shm"; then
  # 751-9402: the I/O coprocessor's UIO block. Its owner word, not file ownership, excludes WAGO's own writers.
  chown 10001:10001 "$wago_onboard_shm" || fail 'io-ownership-failed'
  chmod 0600 "$wago_onboard_shm" || fail 'io-permission-failed'
  test "$(stat -c '%u:%g:%a' "$wago_onboard_shm")" = 10001:10001:600 || fail 'io-permission-unverified'
else
  test -f "$root${WAGO_DIN}" && test ! -L "$root${WAGO_DIN}" &&
    test -f "$root${WAGO_DOUT}" && test ! -L "$root${WAGO_DOUT}" || fail 'missing-register'
  chown 10001:10001 "$root${WAGO_DIN}" "$root${WAGO_DOUT}" || fail 'io-ownership-failed'
  chmod 0400 "$root${WAGO_DIN}" || fail 'io-permission-failed'
  chmod 0600 "$root${WAGO_DOUT}" || fail 'io-permission-failed'
  test "$(stat -c '%u:%g:%a' "$root${WAGO_DIN}")" = 10001:10001:400 &&
    test "$(stat -c '%u:%g:%a' "$root${WAGO_DOUT}")" = 10001:10001:600 || fail 'io-permission-unverified'
fi
# Status LEDs are best-effort: a failed grant only leaves the RUN LED dark.
for led in "$root${WAGO_RUN_LEDS.green}" "$root${WAGO_RUN_LEDS.red}"; do
  if test -f "$led" && test ! -L "$led"; then chown 10001:10001 "$led" && chmod 0600 "$led" || :; fi
done
`;
}

export const WAGO_HARDWARE_PROFILE = CC100_DIGITAL_PROFILE_ID;

export function rootValue(testRoot: string): string {
  if (testRoot && (!testRoot.startsWith('/') || testRoot === '/' || /[\n,]/.test(testRoot)))
    throw new Error('Test root must be an absolute isolated directory without commas');
  return shellQuote(testRoot.replace(/\/$/, ''));
}

/** A missing daemon is not evidence that its container/shim has stopped. */
export function runtimeContainment(): string {
  return `contain_runtime() {
  containment_commands=0
  docker update --restart=no attraccess-wago >/dev/null 2>&1 || containment_commands=1
  docker stop attraccess-wago >/dev/null 2>&1 || containment_commands=1
  if test "$containment_commands" = 0; then
    test "$(docker inspect --format '{{.State.Running}} {{.HostConfig.RestartPolicy.Name}}' attraccess-wago)" = 'false no' || return 1
  else
    # A verified absence is the only successful result when the target did not
    # accept stop. Daemon unavailability/list errors leave containment unknown.
    owned=$(docker container ls -a --no-trunc --filter name=^/attraccess-wago$ --format '{{.ID}}') || return 1
    test -z "$owned" || return 1
  fi
}`;
}

/** Recheck under the install lock immediately before any runtime transaction. */
export function wagoHardwareDeploymentPreflightScript(
  testRoot = '',
  profile: Cc100HardwareProfile = WAGO_HARDWARE_PROFILE,
): string {
  return `${checks(testRoot)}
[ "$platform" = supported ] || { echo "$platform" >&2; exit 1; }
[ "$hardware" = accessible ] || { echo "$hardware" >&2; exit 1; }
[ "$docker_state" = running ] || { echo "$docker_state: $provision" >&2; exit 1; }
[ "$exclusivity" = clear ] || { echo "$exclusivity" >&2; exit 1; }
${profile === CC100_MODBUS_PROFILE_ID ? wagoSerialDeploymentPreflight() : ''}
`;
}

export function wagoHardwareDeploymentDockerArgs(
  testRoot = '',
  profile: Cc100HardwareProfile = WAGO_HARDWARE_PROFILE,
): string {
  rootValue(testRoot);
  if (!isCc100HardwareProfile(profile)) throw new Error('Unsupported CC100 hardware profile');
  const serial =
    profile === CC100_MODBUS_PROFILE_ID
      ? ` --group-add "$wago_serial_gid" --device ${shellQuote(`${testRoot}${CC100_SERIAL_HOST_PATH}:${CC100_SERIAL_PATH}:rw`)}`
      : '';
  // Preflight sets wago_led_* only for present LED files; quoted words survive the :+ expansion.
  const leds = (['green', 'red'] as const)
    .map(
      (die) =>
        ` \${wago_led_${die}:+--mount "type=bind,src=$wago_led_${die},dst=/run/attraccess-wago/io/led-run-${die}"}`,
    )
    .join('');
  // Preflight sets wago_onboard_shm on the 751-9402 only, wago_onboard_registers otherwise: then the block replaces the
  // DIN/DOUT registers.
  const registers = `--mount ${shellQuote(`type=bind,src=${testRoot}${WAGO_DIN},dst=/run/attraccess-wago/io/din,readonly`)} --mount ${shellQuote(`type=bind,src=${testRoot}${WAGO_DOUT},dst=/run/attraccess-wago/io/dout`)}`;
  const onboard = `\${wago_onboard_shm:+--env WAGO_ONBOARD_IO=shared-memory --device "$root/dev/ONBOARD_IO:/run/attraccess-wago/io/onboard:rw"}\${wago_onboard_registers:+${registers}}`;
  return `--user 10001:10001 --cap-drop ALL --security-opt no-new-privileges --network host --env WAGO_HARDWARE_PROFILE=${profile} ${onboard}${leds}${serial}`;
}

/**
 * Without `complete` it leaves out the two slow observations, CODESYS and the host's writers. That is only for callers
 * that grant nothing on it, or that run `hardwareOwnership`, which makes both right before its grant.
 */
export function checks(testRoot: string, complete = true): string {
  return `set -eu
${wagoShellStat()}
root=${rootValue(testRoot)}
# Never inherit a remote Docker context or TCP endpoint from the login shell.
unset DOCKER_HOST DOCKER_CONTEXT DOCKER_TLS_VERIFY DOCKER_CERT_PATH
export DOCKER_HOST=unix:///var/run/docker.sock
docker_cli=$(command -v docker || :)
daemon_cli=$(command -v dockerd || :)
docker() { timeout -k 5 10 "$docker_cli" --host unix:///var/run/docker.sock "$@"; }
config_docker=missing
[ ! -x "$root/etc/config-tools/config_docker" ] || config_docker=present
platform=unsupported-firmware
wago_cc100_identity=
if test -f "$root/etc/os-release" &&
  ${wagoCc100IdentityCheck(true)}; then platform=supported; wago_cc100_identity="supported:$$"; fi
${wagoOnboardIoShell()}
wago_led_green=
wago_led_red=
if test -f "$root${WAGO_RUN_LEDS.green}" && test ! -L "$root${WAGO_RUN_LEDS.green}"; then wago_led_green="$root${WAGO_RUN_LEDS.green}"; fi
if test -f "$root${WAGO_RUN_LEDS.red}" && test ! -L "$root${WAGO_RUN_LEDS.red}"; then wago_led_red="$root${WAGO_RUN_LEDS.red}"; fi
hardware=accessible
if test -z "$wago_onboard_shm" && { ! test -f "$din" || ! test -f "$dout" || test -L "$din" || test -L "$dout"; }; then
  hardware=missing-register
else
  ${wagoPrivilegeProbeShell()}
fi
exclusivity=unknown
${
  complete
    ? `${wagoCodesysClassificationShell()}
codesys_state=$(wago_codesys_classify) || exit 1`
    : 'codesys_state=inactive'
}
if [ "$codesys_state" = active ]; then exclusivity=codesys-active; fi
# WAGO config_runtime/init runtime use S98_runtime. A stopped PLC can return
# at reboot; process absence is not permission to replace its output ownership.
if [ "$exclusivity" = unknown ] && { test -e "$root/etc/rc.d/S98_runtime" || test -L "$root/etc/rc.d/S98_runtime" || test "$(cat "$root/etc/specific/rtsversion" 2>/dev/null || :)" != 0; }; then
  exclusivity=codesys-boot-enabled
fi
docker_state=vendor-package-missing
provision=unsupported-fw31-package-activation
if [ -n "$docker_cli" ] || [ -n "$daemon_cli" ]; then
  docker_state=unsupported-tool-state
  provision=unsupported-tool-state
fi
if [ -n "$docker_cli" ] && [ -n "$daemon_cli" ]; then
  if docker info >/dev/null 2>&1; then
    docker_state=running
    provision=none
    if [ "$exclusivity" = unknown ] && [ "$codesys_state" = inactive ] && [ "$hardware" != missing-register ]; then
      exclusivity=clear
      output_canonical=$(readlink -f "$dout") || exit 1
      containers=$(docker container ls -a --no-trunc --format '{{.ID}}') || exit 1
      for container in $containers; do
        name=$(docker inspect --format '{{.Name}}' "$container") || exit 1
        # The installer stops this exact predecessor under the shared lock.
        [ "$name" != /attraccess-wago ] || continue
        if [ "$name" = /attraccess-wago.previous ]; then
          # A retained update predecessor is exempt only under a root-owned
          # journal matching its full ID, and only while stopped with no restart
          # manager. Names alone must never exempt an additional physical writer.
          update_journal="$root/var/lib/attraccess-wago-update-transaction"
          if test -d "$update_journal" && test ! -L "$update_journal" &&
            test "$(stat -c '%u:%g:%a' "$update_journal")" = 0:0:700 &&
            test -f "$update_journal/previous-id" && test ! -L "$update_journal/previous-id" &&
            test "$(stat -c '%u:%g:%a:%h' "$update_journal/previous-id")" = 0:0:600:1 &&
            test "$(cat "$update_journal/previous-id")" = "$container" &&
            test "$(docker inspect --format '{{.State.Running}}' "$container")" = false &&
            test "$(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$container")" = no; then
            continue
          fi
        fi
        privileged=$(docker inspect --format '{{.HostConfig.Privileged}}' "$container") || exit 1
        case "$privileged" in true) exclusivity=output-container-conflict ;; false) ;; *) exit 1 ;; esac
        mounts=$(docker inspect --format '{{range .Mounts}}{{if eq .Type "bind"}}{{.Source}}{{"\\n"}}{{end}}{{end}}' "$container") || exit 1
        conflict=0
        while IFS= read -r source; do
          [ -n "$source" ] || continue
          # Also reject parent binds (including /sys or /) and canonical aliases.
          canonical=$(readlink -f "$source") || exit 1
          case "$output_canonical" in "$canonical"|"$canonical"/*) conflict=1 ;; esac
          [ "$canonical" != / ] || conflict=1
        done <<EOF_MOUNTS
$mounts
EOF_MOUNTS
        # A device passed through to another container (the 751-9402 I/O block) is a writer too.
        devices=$(docker inspect --format '{{range .HostConfig.Devices}}{{.PathOnHost}}{{"\\n"}}{{end}}' "$container") || exit 1
        while IFS= read -r source; do
          [ -n "$source" ] || continue
          canonical=$(readlink -f "$source") || exit 1
          [ "$canonical" != "$output_canonical" ] || conflict=1
        done <<EOF_DEVICES
$devices
EOF_DEVICES
        [ "$conflict" = 0 ] || exclusivity=output-container-conflict
      done
    fi
    ${
      complete
        ? `if [ "$exclusivity" = clear ]; then
      ${wagoHostIoGuardShell()}
      if ! wago_host_io_guard allow-owned; then exclusivity=unknown; fi
    fi`
        : ''
    }
  elif [ "$platform" = supported ] && [ -x "$root/etc/init.d/dockerd" ]; then
    processes=$(ps -eo comm=) || exit 1
    if ! printf '%s\\n' "$processes" | grep -iq dockerd &&
      test ! -e "$root/var/run/docker.pid" && test ! -L "$root/var/run/docker.pid"; then
      docker_state=installed-stopped
    fi
  fi
fi
if [ "$platform" = supported ] && [ -n "$docker_cli" ] && [ -n "$daemon_cli" ] &&
  [ "$config_docker" = present ] && [ -x "$root/etc/config-tools/get_docker_config" ] &&
  [ -x "$root/etc/config-tools/config_runtime" ] && [ -x "$root/etc/init.d/runtime" ] &&
  [ -x "$root/etc/init.d/dockerd" ]; then
  provision=prepare-controller
  installed=$(timeout -k 5 10 "$root/etc/config-tools/get_docker_config" install-status) || exit 1
  case "$installed" in
    installed) ;;
    'not installed') provision=install-vendor-runtime ;;
    *) provision=unsupported-tool-state ;;
  esac
fi
`;
}
