import { ControllerCommandError, runScript } from '../../ssh/session';

/** A script run as root with a password, over the SSH policy the controller had before it was secured. */
export function runAsRoot(host: string, fingerprint: string, password: string, script: string, timeoutMs = 6 * 60_000) {
  return runScript({ host, fingerprint, user: 'root', auth: { password } }, script, { timeoutMs });
}

/** Whether root may still log in. A login that got a shell counts, also when its command then hung. */
export async function rootLoginOpen(host: string, fingerprint: string, password: string): Promise<boolean> {
  return runAsRoot(host, fingerprint, password, 'id -u', 30_000).then(
    () => true,
    (error) => error instanceof ControllerCommandError,
  );
}

/** Only an answered login counts: a timeout or a dropped connection proves nothing about the password. */
export async function rootLoginAccepted(host: string, fingerprint: string, password: string): Promise<boolean> {
  return runAsRoot(host, fingerprint, password, 'id -u', 30_000).then(
    (output) => output === '0\n',
    () => false,
  );
}
