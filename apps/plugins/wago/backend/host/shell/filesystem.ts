import { wagoShellStat } from './stat';
import rootDirectoryShell from '../../scripts/root-directory.sh';
import { fillShell } from '../../shell-template';

/**
 * Shared root-owned configuration and flock boundary. The caller defines root,
 * config and fail(), and uses umask 077. Existing untrusted paths are rejected;
 * changing their ownership would leave attacker-selected entries in use.
 */
export function wagoShellFilesystemGuard({
  acquireLock = true,
  createConfiguration = true,
  waitForLock = false,
  lockName = 'install.lock',
  descriptor = 9,
}: {
  acquireLock?: boolean;
  createConfiguration?: boolean;
  waitForLock?: boolean;
  lockName?: 'install.lock' | 'supervisor.lock';
  descriptor?: 8 | 9;
} = {}): string {
  return `
${wagoShellRootDirectoryCheck()}
wago_require_root_directory "$root/etc" || fail 'Unsafe configuration parent ownership or permissions'
${
  createConfiguration
    ? `if test ! -e "$config" && test ! -L "$config"; then
  mkdir -m 0700 "$config" || fail 'Cannot create private runtime configuration'
fi`
    : ''
}
test -d "$config" && test ! -L "$config" || fail 'Runtime configuration must be a regular directory'
test "$(stat -c '%u:%g:%a' "$config")" = 0:0:700 || fail 'Unsafe runtime configuration ownership or permissions'
${
  acquireLock
    ? `if test ! -e "$config/${lockName}" && test ! -L "$config/${lockName}"; then
  (set -C; : > "$config/${lockName}") || fail 'Cannot create controller lock'
fi`
    : ''
}
validate_controller_lock() {
  test -f "$config/${lockName}" && test ! -L "$config/${lockName}" &&
    test "$(stat -c '%u:%g:%a:%h' "$config/${lockName}")" = 0:0:600:1
}
validate_controller_lock || fail 'Unsafe controller lock ownership, permissions or file type'
${
  acquireLock
    ? `${
        waitForLock
          ? ''
          : `# The firmware's timeout (BusyBox) leaves a watcher behind that holds every inherited descriptor, this lock
# included, for up to a second after its command ended. That is not another transaction.
take_free_lock() {
  lock_tries=1
  until flock -n ${descriptor}; do
    test "$lock_tries" -lt 3 || return 1
    lock_tries=$((lock_tries + 1))
    sleep 1 || return 1
  done
}
`
      }exec ${descriptor}<>"$config/${lockName}"
  ${
    waitForLock
      ? `command -v timeout >/dev/null || fail 'Bounded controller lock wait unavailable'
  timeout -k 5 310 flock ${descriptor}`
      : 'take_free_lock'
  } || fail 'Another runtime transaction holds the controller lock'
validate_controller_lock || fail 'Controller lock changed during acquisition'`
    : ''
}
`;
}

/** Define a check for a root-owned directory with no group/other write access. */
export function wagoShellRootDirectoryCheck(): string {
  return fillShell(rootDirectoryShell, { SHELL_STAT: wagoShellStat() }).slice(0, -1);
}
