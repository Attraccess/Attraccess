import { wagoShellStat } from '../host/shell/stat';
import supervisorLaunchShell from '../scripts/supervisor-launch.sh';
import { fillShell } from '../shell-template';
import supervisorAcknowledgeShell from '../scripts/supervisor-acknowledge.sh';

/**
 * The caller holds install.lock and defines config, hook and fail(). Release
 * that lock for a completed supervisor gate, then reacquire it before returning
 * to the caller's transaction cleanup. A receipt alone never proves liveness.
 */
export function wagoRuntimeSupervisorLaunchShell(): string {
  return fillShell(supervisorLaunchShell, { SHELL_STAT: wagoShellStat() }).slice(0, -1);
}

/** Acknowledge the request paths captured in "$@" before the successful gate. */
export function wagoRuntimeSupervisorAcknowledgeShell(): string {
  return fillShell(supervisorAcknowledgeShell, { SHELL_STAT: wagoShellStat() }).slice(0, -1);
}
