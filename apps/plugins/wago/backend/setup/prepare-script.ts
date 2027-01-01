import { type Cc100HardwareProfile, CC100_MODBUS_PROFILE_ID } from '../../shared/hardware-profile';
import {
  checks,
  codesysDisabled,
  codesysStopped,
  hardwareOwnership,
  wagoHardwareDeploymentPreflightScript,
} from '../host/hardware-deployment';
import { wagoSerialDeploymentPreflight } from '../host/serial-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import { wagoShellStat } from '../host/shell/stat';
import { DOCKER_READY } from '../runtime/delivery';
import { wagoRuntimeBootScript } from '../runtime/boot';

/**
 * Erases the controller's program and prepares it for the runtime: CODESYS stopped and disabled for good, the
 * firmware's Docker installed and active, exclusive onboard IO and the runtime's boot hook. Only vendor components
 * already on the controller are used. Safe to run again.
 */
export function prepareScript(profile: Cc100HardwareProfile, testRoot = ''): string {
  return `set -eu
umask 077
root='${testRoot}'; config="$root/etc/attraccess-wago"
fail() { echo "$*" >&2; exit 1; }
${wagoShellStat()}
${wagoShellFilesystemGuard({ waitForLock: true })}
${checks(testRoot, false)}
[ "$platform" = supported ] || fail "$platform"
case "$provision" in prepare-controller|install-vendor-runtime) ;; *) fail "$provision" ;; esac
command -v timeout >/dev/null || fail 'bounded-vendor-command-unavailable'
case "$hardware" in accessible|uid10001-access-denied) ;; *) fail "$hardware" ;; esac
${profile === CC100_MODBUS_PROFILE_ID ? wagoSerialDeploymentPreflight() : ''}
test -f "$root/etc/specific/rtsversion" && test ! -L "$root/etc/specific/rtsversion" || fail 'Invalid runtime selection'
rm -f "$config/runtime-enabled" "$config/${DOCKER_READY}"
# The FW31 init has no status command. Explicit stop covers an active process
# even when runtime selection is already 0; the selection override is vendor API.
timeout -k 5 30 "$root/etc/init.d/runtime" stop 1 >/dev/null 2>&1 || fail 'codesys-stop-failed'
timeout -k 5 30 "$root/etc/init.d/runtime" stop 2 >/dev/null 2>&1 || fail 'codesys-stop-failed'
${codesysStopped()}
timeout -k 5 45 "$root/etc/config-tools/config_runtime" --wait runtime-version=0 force-new-version=yes restart-server=NO >/dev/null 2>&1 || fail 'codesys-disable-failed'
# A firmware update restores selection 0 from the old settings but brings back the image's default
# S98_runtime link. config_runtime acts only on a different selection, so it leaves that link; remove it
# as its clear_runtime does, and only when it is the vendor runtime link.
if test "$(cat "$root/etc/specific/rtsversion")" = 0 && test -L "$root/etc/rc.d/S98_runtime"; then
  if test "$(readlink -f "$root/etc/rc.d/S98_runtime")" = "$(readlink -f "$root/etc/init.d/runtime")"; then
    rm -f "$root/etc/rc.d/S98_runtime" || fail 'codesys-boot-enabled'
  fi
fi
${codesysDisabled()}
sync
# Both vendor commands can start dockerd/containerd, which would inherit the install.lock descriptor (9) and hold
# the controller lock for as long as Docker runs. Close it for them.
require_boot_medium() {
  boot_medium=$(timeout -k 5 10 "$root/etc/config-tools/get_filesystem_data" active-partition-medium) || fail 'docker-activation-unverified'
  case "$boot_medium" in ''|sd-card) fail 'Unsupported Docker boot medium' ;; esac
}
if [ "$provision" = install-vendor-runtime ]; then
  require_boot_medium
  timeout -k 5 45 "$root/etc/config-tools/config_docker" install >/dev/null 2>&1 9>&- || fail 'docker-install-failed'
fi
if ! docker info >/dev/null 2>&1 || { test ! -e "$root/etc/rc.d/S99_docker" && test ! -L "$root/etc/rc.d/S99_docker"; }; then
  require_boot_medium
  timeout -k 5 45 "$root/etc/config-tools/config_docker" activate >/dev/null 2>&1 9>&- || fail 'docker-activation-failed'
fi
test -e "$root/etc/rc.d/S99_docker" && test -x "$root/etc/rc.d/S99_docker" || fail 'docker-activation-failed'
test "$(readlink -f "$root/etc/rc.d/S99_docker")" = "$root/etc/init.d/dockerd" || fail 'docker-activation-failed'
test "$(timeout -k 5 10 "$root/etc/config-tools/get_docker_config" activation-status)" = active || fail 'docker-activation-unverified'
docker info >/dev/null 2>&1 || fail 'docker-start-timeout'
test "$(docker version --format '{{.Server.Version}}')" = 25.0.4 || fail 'Unsupported firmware Docker version'
: > "$config/${DOCKER_READY}"
${checks(testRoot, false)}
[ "$exclusivity" = clear ] || fail "$exclusivity"
${hardwareOwnership()}
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
test ! -L "$root/etc/rc.d/S99_zz_attraccess_wago" || fail 'Invalid runtime boot hook'
wago_require_root_directory "$root/etc/rc.d" || fail 'Unsafe boot directory'
boot_stage=$(mktemp "$root/etc/rc.d/.attraccess-wago-stage.XXXXXX")
trap 'rm -f "$boot_stage"' EXIT
trap 'exit 130' HUP INT TERM
cat > "$boot_stage" <<'ATTRACCESS_BOOT'
${wagoRuntimeBootScript(testRoot, profile)}ATTRACCESS_BOOT
chmod 0700 "$boot_stage"
# The runtime's image is being written meanwhile: a plain sync would wait for all of it.
sync "$boot_stage"
mv -f "$boot_stage" "$root/etc/rc.d/S99_zz_attraccess_wago"
sync "$root/etc/rc.d"
`;
}
