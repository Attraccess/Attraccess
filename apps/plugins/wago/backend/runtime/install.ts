import { wagoShellStat } from '../host/shell/stat';
import { shellQuote } from '../ssh/quote';
import capacityShell from '../scripts/capacity.sh';
import { fillShell } from '../shell-template';

export function boundedDocker(): string {
  return 'docker() { timeout -k 5 45 docker --host unix:///var/run/docker.sock "$@"; }';
}

/**
 * Read-only storage and tool checks. The bundle is uploaded once, under /var/lib, and its image is streamed from there
 * into Docker, so /var/lib needs the size of the bundle and Docker's storage three times that. /etc only receives
 * small configuration files. Needs on one filesystem add up, plus 16 MiB of headroom per filesystem.
 *
 * Three times the bundle is a reserve, not a proven bound: compressed or sparse layers can need more.
 */
function capacityPreflightScript(
  bytes: number,
  testRoot: string,
  /** `setup`: before the preparation, when Docker may not run yet. `switch`: Docker runs and takes the image. */
  before: 'setup' | 'switch',
): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 512 * 1024 * 1024) throw new Error('Invalid bundle size');
  if (testRoot && (!testRoot.startsWith('/') || testRoot === '/' || testRoot.includes('\n')))
    throw new Error('Test root must be an absolute isolated directory');
  const withDocker = before === 'switch';
  return fillShell(capacityShell, {
    DOCKER_TOOL: withDocker ? 'docker ' : '',
    SHELL_STAT: wagoShellStat(),
    DOCKER_ROOT: withDocker
      ? `${boundedDocker()}
docker_root=$(docker info --format '{{.DockerRootDir}}')
case "$docker_root" in /*) ;; *) fail 'Invalid Docker storage root' ;; esac`
      : '',
    STORAGE_PATHS: `${shellQuote(testRoot + '/etc')} ${shellQuote(testRoot + '/var/lib')}${withDocker ? ' "$docker_root"' : ''}`,
    // A setup deletes what an earlier attempt left before it uploads. A bundle that is already uploaded (the setup
    // checks again once Docker runs) needs no second place.
    SET_LEFTOVERS: withDocker
      ? '  case "$storage_path" in */var/lib) set -- "$storage_path"/attraccess-wago-switch/bundle.*.tar ;; esac'
      : `  case "$storage_path" in
    */etc) set -- "$storage_path/attraccess-wago" ;;
    */var/lib) set -- "$storage_path"/attraccess-wago* ;;
  esac`,
    KIB: String(Math.ceil(bytes / 1024)),
  });
}

/** Before an image is loaded into the running Docker. */
export function runtimeUpdateCapacityPreflightScript(bytes: number, testRoot = ''): string {
  return capacityPreflightScript(bytes, testRoot, 'switch');
}

/** Before a setup changes the controller: no Docker query, and what an earlier attempt left counts as free. */
export function runtimeBundleStagingCapacityPreflightScript(bytes: number, testRoot = ''): string {
  return capacityPreflightScript(bytes, testRoot, 'setup');
}
