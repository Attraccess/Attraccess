/**
 * Takes the runtime off a controller, for a new setup and for a removal. The IP address, Docker and the disabled
 * CODESYS runtime stay as they are. Idempotent: a removal that stopped part-way runs it again.
 */
import { WAGO_DOUT } from '../host/hardware-deployment';
import { wagoShellFilesystemGuard } from '../host/shell/filesystem';
import { shellQuote } from '../ssh/quote';
import { boundedDocker } from './install';
import removalShell from '../scripts/removal.sh';
import { fillShell } from '../shell-template';

const RUNTIME_REPOSITORY = 'ghcr.io/attraccess/wago-cc100-runtime';

/** Matches `DECOMMISSION_MARKER` of the runtime: with it, a stopping runtime switches every output off. */
const DECOMMISSION_MARKER = 'decommission';

function header(testRoot: string): string {
  if (testRoot && (!testRoot.startsWith('/') || testRoot === '/' || /[\n']/.test(testRoot)))
    throw new Error('Test root must be an absolute isolated directory');
  return `set -eu
umask 077
root=${shellQuote(testRoot)}
fail() { echo "$*" >&2; exit 1; }`;
}

/**
 * Stops and removes the runtime container, its image, its state with the broker credentials and its boot hook. No
 * server takes over a removed controller, so every output is switched off, whatever its disconnect policy.
 */
export function runtimeRemovalScript(testRoot = ''): string {
  return fillShell(removalShell, {
    HEADER: header(testRoot),
    DOUT: WAGO_DOUT,
    LOCK_WAIT: wagoShellFilesystemGuard({ waitForLock: true }),
    MARKER: DECOMMISSION_MARKER,
    BOUNDED_DOCKER: boundedDocker(),
    REPOSITORY: RUNTIME_REPOSITORY,
  });
}
