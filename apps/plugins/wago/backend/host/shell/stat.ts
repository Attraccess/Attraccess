import statShell from '../../scripts/stat.sh';
import { fillShell } from '../../shell-template';

/** GNU metadata formats used by our guards, with the FW31 BusyBox terse ABI only. */
export function wagoShellStat(): string {
  return fillShell(statShell);
}
