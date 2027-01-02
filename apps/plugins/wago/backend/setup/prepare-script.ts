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
import { DOCKER_READY } from '../changes/device-scripts';
import { wagoRuntimeBootScript } from '../runtime/boot';
import prepareShell from '../scripts/prepare.sh';
import { fillShell } from '../shell-template';

/**
 * Erases the controller's program and prepares it for the runtime: CODESYS stopped and disabled for good, the
 * firmware's Docker installed and active, exclusive onboard IO and the runtime's boot hook. Only vendor components
 * already on the controller are used. Safe to run again.
 */
export function prepareScript(profile: Cc100HardwareProfile, testRoot = ''): string {
  return fillShell(prepareShell, {
    TEST_ROOT: testRoot,
    SHELL_STAT: wagoShellStat(),
    LOCK_WAIT: wagoShellFilesystemGuard({ waitForLock: true }),
    HOST_CHECKS: checks(testRoot, false),
    DOCKER_READY,
    SERIAL_PREFLIGHT: profile === CC100_MODBUS_PROFILE_ID ? wagoSerialDeploymentPreflight() : '',
    CODESYS_STOPPED: codesysStopped(),
    CODESYS_DISABLED: codesysDisabled(),
    HARDWARE_OWNERSHIP: hardwareOwnership(),
    PREFLIGHT: wagoHardwareDeploymentPreflightScript(testRoot, profile),
    // The marker line of the here-document supplies the last line break.
    BOOT_SCRIPT: wagoRuntimeBootScript(testRoot, profile).replace(/\n$/, ''),
  });
}
