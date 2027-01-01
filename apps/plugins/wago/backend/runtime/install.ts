import { CC100_DIGITAL_PROFILE_ID, type Cc100HardwareProfile } from '../../shared/hardware-profile';
import { wagoHardwareDeploymentPreflightScript } from '../host/hardware-deployment';
import { wagoShellStat } from '../host/shell/stat';
import { shellQuote } from '../ssh/quote';
import capacityShell from '../scripts/capacity.sh';
import { fillShell } from '../shell-template';

export function boundedDocker(): string {
  return 'docker() { timeout -k 5 45 docker --host unix:///var/run/docker.sock "$@"; }';
}

/**
 * Read-only capacity/tool checks. Staging is checked before preparation; the full
 * check requires activated Docker on its local socket and never guesses its root.
 *
 * B is the authenticated, plain outer tar size (bounds the extracted image.tar).
 * Peak phases: upload E=B; move E=B,T=B (even equal st_dev can be bind mounts);
 * extraction/load T=B,V=B,D=3B. Sum by st_dev, then take the phase maximum,
 * adding 16 MiB once per filesystem for configuration/journals and headroom.
 * No credit is taken for deleting old state, cached layers, or existing uploads. Only a setup, which deletes what an
 * earlier attempt left before it copies anything, counts those files as free.
 *
 * The retained Docker 3B reserve is an admission policy, NOT an expansion bound:
 * compressed/sparse layers and filesystem metadata can exceed it. A verified
 * image expansion bound is needed before claiming guaranteed Docker capacity.
 */
function bundleCapacityPreflightScript(
  bytes: number,
  testRoot: string,
  {
    includeDocker = true,
    update = false,
    reclaimLeftovers = false,
  }: {
    includeDocker?: boolean;
    update?: boolean;
    reclaimLeftovers?: boolean;
  } = {},
): string {
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 512 * 1024 * 1024) throw new Error('Invalid bundle size');
  if (testRoot && (!testRoot.startsWith('/') || testRoot === '/' || testRoot.includes('\n')))
    throw new Error('Test root must be an absolute isolated directory');
  return fillShell(capacityShell, {
    DOCKER_TOOL: includeDocker ? 'docker ' : '',
    SHELL_STAT: wagoShellStat(),
    DOCKER_ROOT: includeDocker
      ? `${boundedDocker()}
docker_root=$(docker info --format '{{.DockerRootDir}}')
case "$docker_root" in /*) ;; *) fail 'Invalid Docker storage root' ;; esac`
      : '',
    CONFIG_PATH: shellQuote(testRoot + '/etc/attraccess-wago'),
    ETC_PATH: shellQuote(testRoot + '/etc'),
    STORAGE_PATHS: update
      ? shellQuote(testRoot + '/var/lib')
      : `"$storage_config" ${['/tmp', '/var/lib'].map((path) => shellQuote(testRoot + path)).join(' ')}`,
    DOCKER_PATH: includeDocker ? ' "$docker_root"' : '',
    RECLAIM: reclaimLeftovers
      ? `
  case "$storage_path" in
    */etc/attraccess-wago) set -- "$storage_path" ;;
    */tmp) set -- "$storage_path/attraccess-wago-runtime.tar" ;;
    */var/lib) set -- "$storage_path"/attraccess-wago* ;;
    *) set -- ;;
  esac
  for leftover do
    test -e "$leftover" && test ! -L "$leftover" || continue
    storage_du=$(du -sk "$leftover") || fail "Cannot measure leftovers: $leftover"
    storage_reclaim=$((storage_reclaim + \${storage_du%%[!0-9]*}))
  done`
      : '',
    UPDATE: String(update ? 1 : 0),
    KIB: String(Math.ceil(bytes / 1024)),
  });
}

/** After activation: recheck staging and the discovered Docker root together. */
export function runtimeBundleCapacityPreflightScript(bytes: number, testRoot = ''): string {
  return bundleCapacityPreflightScript(bytes, testRoot);
}

/** Delivery still requires the exclusive hardware gate after preparation. */
export function runtimeBundlePreflightScript(
  bytes: number,
  testRoot = '',
  profile: Cc100HardwareProfile = CC100_DIGITAL_PROFILE_ID,
): string {
  return `${runtimeBundleCapacityPreflightScript(bytes, testRoot)}
${wagoHardwareDeploymentPreflightScript(testRoot, profile)}
`;
}

/** A switch keeps one verified bundle and streams its image into Docker. */
export function runtimeUpdateCapacityPreflightScript(bytes: number, testRoot = ''): string {
  return bundleCapacityPreflightScript(bytes, testRoot, { update: true });
}

/** Before preparation: staging/tools only, with no Docker daemon query. */
export function runtimeBundleStagingCapacityPreflightScript(
  bytes: number,
  testRoot = '',
  reclaimLeftovers = false,
): string {
  return bundleCapacityPreflightScript(bytes, testRoot, { includeDocker: false, reclaimLeftovers });
}
