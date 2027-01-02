import { readFile } from 'node:fs/promises';
import { pinnedHostKey } from './host-identity';
import { run } from './run';
import { ControllerCommandError, runScript, type SshTarget } from './session';

jest.mock('./host-identity', () => ({ pinnedHostKey: jest.fn() }));
jest.mock('./run', () => ({ run: jest.fn() }));

const target = (user: string, auth: SshTarget['auth']): SshTarget => ({
  host: '192.168.1.20',
  fingerprint: 'SHA256:pinned',
  user,
  auth,
});
const finished = (over: object = {}) => ({ code: 0, stdout: 'OK\n', stderr: '', stopped: null, ...over }) as never;

describe('a script on the controller', () => {
  beforeEach(() => {
    jest.mocked(pinnedHostKey).mockResolvedValue({ knownHosts: 'host key', algorithms: 'ssh-ed25519' });
    jest.mocked(run).mockReset().mockResolvedValue(finished());
  });

  it('pins the host key and sends neither the password nor the script on the command line', async () => {
    let askpass = '';
    jest.mocked(run).mockImplementation(async (_command, _args, options) => {
      askpass = await readFile((options.env as Record<string, string>).SSH_ASKPASS, 'utf8');
      return finished();
    });
    await expect(
      runScript(target('admin', { password: 'secret-pass' }), 'echo hidden', { timeoutMs: 1000 }),
    ).resolves.toBe('OK\n');
    const [command, args, options] = jest.mocked(run).mock.calls[0];
    expect(command).toBe('ssh');
    expect(args).toContain('StrictHostKeyChecking=yes');
    expect(args.join(' ')).toContain("sudo -S -p '' sh -c");
    expect(args.join(' ')).not.toMatch(/secret-pass|echo hidden/);
    expect(askpass).not.toContain('secret-pass');
    expect(options.input).toBe(`secret-pass\n${Buffer.from('echo hidden').toString('base64')}\n`);
  });

  it('logs in as root with a key, without sudo', async () => {
    await runScript(target('root', { privateKey: 'key' }), 'true', { timeoutMs: 1000 });
    const [, args, options] = jest.mocked(run).mock.calls[0];
    expect(args).toContain('-i');
    expect(args.join(' ')).not.toContain('sudo');
    expect(options.input).toBe(`${Buffer.from('true').toString('base64')}\n`);
  });

  it('has the controller read a script on its own at once, and only its first line when a file follows', async () => {
    const root = target('root', { privateKey: 'key' });
    await runScript(root, 'echo ü', { timeoutMs: 1000 });
    await runScript(root, 'echo ü', { timeoutMs: 1000, file: '/bundle.tar' });
    const [alone, withFile] = jest.mocked(run).mock.calls.map(([, args]) => args.at(-1));
    expect(alone).toContain('-eq 7');
    expect(alone).not.toContain('read -r payload');
    expect(withFile).toContain('read -r payload');
  });

  it('reports a failed script with its exit code, and a missing ssh client as missing tools', async () => {
    const root = target('root', { privateKey: 'key' });
    jest.mocked(run).mockResolvedValue(finished({ code: 7, stdout: 'CODE', stopped: 'timeout' }));
    const failure = await runScript(root, 'false', { timeoutMs: 1000 }).catch((error) => error);
    expect(failure).toBeInstanceOf(ControllerCommandError);
    expect(failure).toMatchObject({ exitCode: 7, timedOut: true });
    jest.mocked(run).mockResolvedValue(finished({ code: null, stopped: 'missing' }));
    await expect(runScript(root, 'true', { timeoutMs: 1000 })).rejects.toMatchObject({
      failure: 'tools-missing',
    });
    jest.mocked(run).mockResolvedValue(finished({ code: 255, stderr: 'Permission denied (publickey).' }));
    await expect(runScript(root, 'true', { timeoutMs: 1000 })).rejects.not.toBeInstanceOf(ControllerCommandError);
  });
});
