import { classifySshStderr, WAGO_SSH_FAILURE_MESSAGES, WagoSshError } from './ssh-errors';

describe('SSH failure classification', () => {
  it.each([
    ['root@192.168.8.190: Permission denied (publickey,password).\n', 255, 'authentication'],
    ['admin@10.0.0.5: Permission denied (password).\r\n', 255, 'authentication'],
    [
      '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nHost key verification failed.\n',
      255,
      'host-key-changed',
    ],
    ['Host key verification failed.\n', 255, 'host-key-changed'],
    ['ssh: connect to host 192.168.8.190 port 22: Connection refused\n', 255, 'refused'],
    ['ssh: connect to host 192.168.8.190 port 22: Operation timed out\n', 255, 'unreachable'],
    ['ssh: connect to host 192.168.8.190 port 22: No route to host\n', 255, 'unreachable'],
    ['Connection closed by 192.168.8.190 port 22\n', 255, 'connection-lost'],
    ['client_loop: send disconnect: Broken pipe\n', 255, 'connection-lost'],
    ['Timeout, server 192.168.8.190 not responding.\n', 255, 'connection-lost'],
    ['[sudo] password for admin: Sorry, try again.\n', 1, 'sudo'],
    ['[sudo] password for admin: sudo: 1 incorrect password attempt\n', 1, 'sudo'],
    ['Sorry, try again.\n[sudo] password for admin: \nsudo: 3 incorrect password attempts\n', 1, 'sudo'],
    [
      'admin is not in the sudoers file.  This incident will be reported.\nsudo: admin is not in the sudoers file\n',
      1,
      'sudo',
    ],
    ['sh: sudo: not found\n', 127, 'sudo'],
  ] as const)('maps %j (exit %s) to %s', (stderr, code, failure) => {
    expect(classifySshStderr(stderr, code)).toBe(failure);
  });

  it('never classifies a remote command that printed "Permission denied" and failed on its own', () => {
    expect(classifySshStderr('chmod: /etc/x: Permission denied (os error)\n', 1)).toBeNull();
    expect(classifySshStderr('Permission denied (publickey).\n', 0)).toBeNull();
  });

  it('carries only the fixed text', () => {
    for (const failure of Object.keys(WAGO_SSH_FAILURE_MESSAGES) as (keyof typeof WAGO_SSH_FAILURE_MESSAGES)[]) {
      const error = new WagoSshError(failure);
      expect(error.message).toBe(WAGO_SSH_FAILURE_MESSAGES[failure]);
      expect(error.failure).toBe(failure);
    }
  });
});
