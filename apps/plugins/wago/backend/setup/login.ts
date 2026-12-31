/** How the setup gets a root shell on a controller, whatever state an earlier attempt left it in. */
import type { WagoCommissioningSessionRow, WagoManagedAccessRow } from '../storage';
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
async function accepted(target: SshTarget): Promise<boolean> {
  try {
    await runOn(target, 'true\n', { timeoutMs: 45_000 });
    return true;
  } catch (error) {
    if (error instanceof WagoSshError && error.failure === 'authentication') return false;
    // The password was accepted, but the account may not become root.
    if (error instanceof ControllerCommandError) throw new SetupError('login-rights', error.exitCode);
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
  supplied?: TemporarySshCredential;
}

export async function openRoot(
  candidates: LoginCandidates,
  managed: WagoManagedRuntimeService,
  guard: CommissioningOperationGuard,
): Promise<SshTarget> {
  const { host, fingerprint, setupKey, retained, supplied } = candidates;
  const target = (user: string, auth: SshTarget['auth']): SshTarget => ({ host, fingerprint, user, auth });
  if (setupKey) {
    const login = target('root', { privateKey: setupKey });
    if (await accepted(login)) return login;
  }
  if (retained && retained.row.fingerprint === fingerprint) {
    const recovery = target('root', { password: retained.recoveryPassword });
    if (await accepted(recovery)) return recovery;
    // A secured controller first hands password login back through the key Attraccess kept.
    const password = await managed.restoreBootstrapLogin(retained.row, retained.recoveryPassword, guard);
    if (password !== null) return target('root', { password });
  }
  const factory = target('root', { password: WAGO_STOCK_ROOT_PASSWORD });
  if (await accepted(factory)) return factory;
  if (supplied?.password) {
    const own = target(supplied.username, { password: supplied.password });
    if (await accepted(own)) return own;
  }
  throw new SetupError(retained ? 'reset-required' : 'password-refused');
}
