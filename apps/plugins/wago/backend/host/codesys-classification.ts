import { wagoCc100IdentityCheck } from './firmware-identity';
import { wagoShellStat } from './shell/stat';
import codesysClassifyShell from '../scripts/codesys-classify.sh';
import { fillShell } from '../shell-template';

/** Runtime classification only: this never grants permission to own DOUT. Requires root (or an isolated fixture root). */
export function wagoCodesysClassificationShell(): string {
  return fillShell(codesysClassifyShell, { SHELL_STAT: wagoShellStat(), IDENTITY_CHECK: wagoCc100IdentityCheck(true) });
}
