/**
 * Fixed, actionable texts for SSH failures. Classification reads subprocess stderr in memory against a fixed set of
 * patterns; only these texts ever leave the process, never the subprocess output itself.
 */
export type WagoSshFailure =
  'authentication' | 'sudo' | 'host-key-changed' | 'refused' | 'unreachable' | 'connection-lost' | 'tools-missing';

export const WAGO_SSH_FAILURE_MESSAGES: Record<WagoSshFailure, string> = {
  authentication: 'The controller rejected the SSH username or password. Check the credentials and try again.',
  sudo: 'The SSH account could not run commands with sudo on the controller (wrong password, sudo not allowed or not installed). Use root or an account that may use sudo, and try again.',
  'host-key-changed':
    "The controller's SSH host key changed since it was scanned; do not continue until you have checked why.",
  refused:
    'The controller refused the SSH connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.',
  unreachable:
    'The controller did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address, then try again.',
  'connection-lost':
    'The SSH connection to the controller was lost during the operation. Check its power and network, then retry.',
  'tools-missing':
    'The Attraccess server is missing the OpenSSH client tools (ssh-keyscan / ssh-keygen). Install OpenSSH on the server.',
};

export class WagoSshError extends Error {
  constructor(readonly failure: WagoSshFailure) {
    super(WAGO_SSH_FAILURE_MESSAGES[failure]);
  }
}

const connectFailure = /^ssh: connect to host \S+ port \d+: (.+)$/m;

/**
 * The known failure an OpenSSH client run left in its stderr, or null. `code` is the client's exit code: the client's
 * own failures exit with 255, a remote command's exit code passes through, so only sudo is read from other codes.
 */
export function classifySshStderr(stderr: string, code: number | null): WagoSshFailure | null {
  if (code === 255) {
    if (/REMOTE HOST IDENTIFICATION HAS CHANGED|^Host key verification failed\.$/m.test(stderr))
      return 'host-key-changed';
    if (/^(?:\S+: )?Permission denied \(/m.test(stderr)) return 'authentication';
    const connect = connectFailure.exec(stderr)?.[1] ?? '';
    if (/^Connection refused/.test(connect)) return 'refused';
    if (
      /^(?:Operation timed out|Connection timed out|No route to host|Network is unreachable|Host is down)/.test(connect)
    )
      return 'unreachable';
    if (
      /^(?:Connection (?:closed|reset) by|Connection to \S+ closed by remote host|client_loop: send disconnect|Timeout, server \S+ not responding|kex_exchange_identification|Connection timed out during banner exchange|Broken pipe)/m.test(
        stderr,
      )
    )
      return 'connection-lost';
    return null;
  }
  // `sudo -S` writes its prompt without a newline, so its messages may follow `[sudo] password for <user>: `.
  if (
    code !== 0 &&
    /sudo: [^\n]*(?:incorrect password|password is required|not in the sudoers|not allowed|no tty present)|Sorry, try again\.|sudo: (?:command )?not found/.test(
      stderr,
    )
  )
    return 'sudo';
  return null;
}
