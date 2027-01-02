import { wagoShellStat } from './shell/stat';
import hostIoGuardShell from '../scripts/host-io-guard.sh';
import { fillShell } from '../shell-template';

/** Host checks shared by commissioning and every runtime start. The caller supplies
 * root, dout and a bounded local-socket docker() function. Errors return to the
 * caller so its containment handler remains responsible for stopping the writer.
 */
export function wagoHostIoGuardShell(): string {
  return fillShell(hostIoGuardShell, { SHELL_STAT: wagoShellStat() });
}
