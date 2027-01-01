import { type Cc100HardwareProfile, CC100_MODBUS_PROFILE_ID } from '../../shared/hardware-profile';
import { wagoCc100IdentityCheck } from '../host/firmware-identity';
import {
  checks,
  hardwareOwnership,
  rootValue,
  runtimeContainment,
  WAGO_HARDWARE_PROFILE,
  wagoHardwareDeploymentPreflightScript,
} from '../host/hardware-deployment';
import {
  wagoRuntimeSupervisorAcknowledgeShell,
  wagoRuntimeSupervisorLaunchShell,
  wagoRuntimeSupervisorRestShell,
} from './supervisor';
import { wagoSerialDeploymentPreflight } from '../host/serial-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import bootShell from '../scripts/boot.sh';
import { fillShell } from '../shell-template';
export function wagoRuntimeBootScript(testRoot = '', profile: Cc100HardwareProfile = WAGO_HARDWARE_PROFILE): string {
  // The shebang is added here: Jest drops it from an imported file.
  return `#!/bin/sh\n${fillShell(bootShell, {
    ROOT: rootValue(testRoot),
    CONTAINMENT: runtimeContainment(),
    LOCK: wagoShellFilesystemGuard(),
    SUPERVISOR_LOCK: wagoShellFilesystemGuard({ lockName: 'supervisor.lock', descriptor: 8 }),
    ACKNOWLEDGE: wagoRuntimeSupervisorAcknowledgeShell(),
    LAUNCH: wagoRuntimeSupervisorLaunchShell(),
    IDENTITY_CHECK: wagoCc100IdentityCheck(true),
    HOST_CHECKS: checks(testRoot, false),
    HARDWARE_OWNERSHIP: hardwareOwnership(),
    PREFLIGHT: wagoHardwareDeploymentPreflightScript(testRoot, profile),
    REST: wagoRuntimeSupervisorRestShell(),
    COMPLETE_CHECKS: checks(testRoot),
    SERIAL_PREFLIGHT: profile === CC100_MODBUS_PROFILE_ID ? wagoSerialDeploymentPreflight() : '',
  })}`;
}
