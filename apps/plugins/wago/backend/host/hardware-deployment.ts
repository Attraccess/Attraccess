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
import hardwareOwnershipShell from '../scripts/hardware-ownership.sh';
import { fillShell } from '../shell-template';
import hostChecksShell from '../scripts/host-checks.sh';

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
  return fillShell(hardwareOwnershipShell, {
    CODESYS_DISABLED: codesysDisabled(),
    HOST_IO_GUARD: wagoHostIoGuardShell(),
    ONBOARD_IO: wagoOnboardIoShell(),
    DIN: WAGO_DIN,
    DOUT: WAGO_DOUT,
    LED_GREEN: WAGO_RUN_LEDS.green,
    LED_RED: WAGO_RUN_LEDS.red,
  });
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
  return fillShell(hostChecksShell, {
    SHELL_STAT: wagoShellStat(),
    ROOT: rootValue(testRoot),
    IDENTITY_CHECK: wagoCc100IdentityCheck(true),
    ONBOARD_IO: wagoOnboardIoShell(),
    LED_GREEN: WAGO_RUN_LEDS.green,
    LED_RED: WAGO_RUN_LEDS.red,
    PRIVILEGE_PROBE: wagoPrivilegeProbeShell(),
    CODESYS_STATE: complete
      ? `${wagoCodesysClassificationShell()}
codesys_state=$(wago_codesys_classify) || exit 1`
      : 'codesys_state=inactive',
    HOST_WRITERS_CHECK: complete
      ? `if [ "$exclusivity" = clear ]; then
      ${wagoHostIoGuardShell()}
      if ! wago_host_io_guard allow-owned; then exclusivity=unknown; fi
    fi`
      : '',
  });
}
