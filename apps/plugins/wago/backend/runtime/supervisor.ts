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

/**
 * Every gate holds install.lock and keeps one of the controller's two cores busy for its whole duration, so a runtime
 * that keeps running passes the next gate only after 30 seconds. A stopped or disabled runtime or a start request ends
 * the pause. The caller defines docker() and root.
 */
export function wagoRuntimeSupervisorRestShell(): string {
  return `rest_while_running() {
  rest=0
  runtime_pid=$(docker inspect --format '{{.State.Pid}}' attraccess-wago) || return 0
  case "$runtime_pid" in ''|0|*[!0-9]*) return 0 ;; esac
  while test "$rest" -lt 30 && test -f "$config/runtime-enabled" && test -d "$root/proc/$runtime_pid"; do
    for request in "$config"/supervisor-start.*; do
      if test -d "$request" && test ! -e "$request/ready"; then return 0; fi
    done
    sleep 2
    rest=$((rest + 2))
  done
}`;
}
