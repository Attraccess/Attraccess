import { shellQuote } from '../ssh/quote';
import privilegeVerifyShell from '../scripts/privilege-verify.sh';
import { fillShell } from '../shell-template';
import privilegeProbeShell from '../scripts/privilege-probe.sh';

/** No external commands after the transition: inspect this shell, then test access without opening registers. */
export function wagoPrivilegeVerificationShell(): string {
  return fillShell(privilegeVerifyShell).slice(0, -1);
}

export function wagoPrivilegeProbeShell(): string {
  const verification = shellQuote(wagoPrivilegeVerificationShell());
  // A function scopes transition argv without replacing the caller's pending mount arguments.
  return fillShell(privilegeProbeShell, { VERIFICATION: verification }).slice(0, -1);
}
