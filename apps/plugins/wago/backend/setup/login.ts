/** How the setup gets a root shell on a controller, whatever state an earlier attempt left it in. */
import type { SetupCredentials } from '../../shared/setup';
import type { WagoManagedAccessRow } from '../storage';
import type { TemporarySshCredential } from './model';
import { WagoManagedRuntimeService } from '../runtime/managed/service';
import { WAGO_STOCK_ROOT_PASSWORD } from '../runtime/decommission';
import type { CommissioningOperationGuard } from '../runtime/operation-guard';
import { ControllerCommandError, runScript, type ScriptOptions, type SshTarget } from '../ssh/session';
import { WagoSshError } from '../ssh/ssh-errors';
import { SetupError, setupError } from './failure';

export const SCRIPT_TIMEOUT_MS = 6 * 60_000;

export const runOn = (target: SshTarget, script: string, options: Partial<ScriptOptions> = {}): Promise<string> =>
  runScript(target, script, { timeoutMs: SCRIPT_TIMEOUT_MS, ...options });

/** False when the login is refused; any other failure says nothing about the login and is thrown. */
async function accepted(target: SshTarget, signal: AbortSignal): Promise<boolean> {
  try {
    await runOn(target, 'true\n', { timeoutMs: 45_000, signal });
    return true;
  } catch (error) {
    if (error instanceof WagoSshError && error.failure === 'authentication') return false;
    // The password was accepted, but the account may not become root. A command that never ended proves neither.
    if (error instanceof ControllerCommandError)
      throw error.timedOut ? new SetupError('controller-unreachable') : new SetupError('login-rights', error.exitCode);
    throw setupError(error);
  }
}

export interface LoginCandidates {
  host: string;
  /** The host key the login is pinned to. No credential is ever sent to another key. */
  fingerprint: string;
  /** Attraccess's own temporary key of an earlier attempt. */
  setupKey?: string | null;
  /** Access Attraccess kept from managing this controller before. */
  retained?: { row: WagoManagedAccessRow; recoveryPassword: string } | null;
  /** Passwords to try, in this order: only those a person allowed for this controller. */
  passwords?: TemporarySshCredential[];
}

export const FACTORY_LOGIN: TemporarySshCredential = { username: 'root', password: WAGO_STOCK_ROOT_PASSWORD };

/** The factory login first, so that an entered password is only sent to a controller that needs one. */
export const enteredLogins = ({ username, password }: SetupCredentials): TemporarySshCredential[] => [
  FACTORY_LOGIN,
  ...(password ? [{ username: username?.trim() || 'root', password }] : []),
];

export async function openRoot(
  candidates: LoginCandidates,
  managed: WagoManagedRuntimeService,
  guard: CommissioningOperationGuard,
): Promise<SshTarget> {
  const { host, fingerprint, setupKey, retained, passwords = [] } = candidates;
  const target = (user: string, auth: SshTarget['auth']): SshTarget => ({ host, fingerprint, user, auth });
  if (setupKey) {
    const login = target('root', { privateKey: setupKey });
    if (await accepted(login, guard.signal)) return login;
  }
  if (retained && retained.row.fingerprint === fingerprint) {
    const recovery = target('root', { password: retained.recoveryPassword });
    if (await accepted(recovery, guard.signal)) return recovery;
    // A secured controller first hands password login back through the key Attraccess kept.
    const password = await managed.restoreBootstrapLogin(retained.row, retained.recoveryPassword, guard, host);
    if (password !== null) return target('root', { password });
  }
  for (const { username, password } of passwords) {
    const login = target(username, { password });
    if (await accepted(login, guard.signal)) return login;
  }
  throw new SetupError('password-refused');
}
