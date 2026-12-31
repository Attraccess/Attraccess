import { ControllerCommandError, runScript } from '../../ssh/session';

/** A script run as root with a password, over the SSH policy the controller had before it was secured. */
export function runAsRoot(host: string, fingerprint: string, password: string, script: string, timeoutMs = 6 * 60_000) {
  return runScript({ host, fingerprint, user: 'root', auth: { password } }, script, { timeoutMs });
}

export async function rootLoginAccepted(host: string, fingerprint: string, password: string): Promise<boolean> {
  try {
    return (await runAsRoot(host, fingerprint, password, 'id -u', 15_000)) === '0\n';
  } catch (error) {
    if (error instanceof ControllerCommandError) return true;
    return false;
  }
}
