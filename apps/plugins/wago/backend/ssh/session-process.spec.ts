/** `session.ts` with a real child process: an `ssh` of this spec stands in for OpenSSH. */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pinnedHostKey } from './host-identity';
import { ControllerCommandError, runScript, type SshTarget } from './session';
import { WagoSshError } from './ssh-errors';

jest.mock('./host-identity', () => ({ pinnedHostKey: jest.fn() }));
jest.mock('node:os', () => {
  const os = jest.requireActual<typeof import('node:os')>('node:os');
  return { ...os, tmpdir: jest.fn(os.tmpdir) };
});

const target = (host: string): SshTarget => ({
  host,
  fingerprint: 'SHA256:pinned',
  user: 'root',
  auth: { privateKey: 'PRIVATE KEY' },
});

describe('an ssh call', () => {
  const path = process.env.PATH;
  const temporary = tmpdir();
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(temporary, 'wago-session-spec-'));
    mkdirSync(join(directory, 'tmp'));
    jest.mocked(tmpdir).mockReturnValue(join(directory, 'tmp'));
    process.env.PATH = `${directory}:${path}`;
    jest.mocked(pinnedHostKey).mockReset().mockResolvedValue({ knownHosts: 'host key', algorithms: 'ssh-ed25519' });
  });
  afterEach(() => {
    process.env.PATH = path;
    rmSync(directory, { recursive: true, force: true });
  });

  /** What ssh does; it first notes the key file it was given, and that it started. */
  function ssh(does: string) {
    const note = `for argument; do case \${before:-} in -i) cat "$argument" > "${directory}/key" ;; esac; before=$argument; done`;
    writeFileSync(join(directory, 'ssh'), `#!/bin/sh\n${note}\n: > "${directory}/started"\n${does}\n`);
    chmodSync(join(directory, 'ssh'), 0o700);
  }
  const call = (host = '10.0.0.5', options: { timeoutMs?: number; signal?: AbortSignal } = {}) =>
    runScript(target(host), 'true\n', { timeoutMs: 20_000, ...options });
  const failure = (...args: Parameters<typeof call>) =>
    call(...args).then(
      () => undefined,
      (error) => error,
    );
  /** The key was written for ssh, and nothing of the call is left. */
  function keyGone() {
    expect(readFileSync(join(directory, 'key'), 'utf8')).toBe('PRIVATE KEY');
    expect(readdirSync(join(directory, 'tmp'))).toEqual([]);
  }

  it('gives ssh the key as a file only while it runs', async () => {
    ssh('echo answer');
    await expect(call()).resolves.toBe('answer\n');
    keyGone();
  });

  it('ends when the time is up', async () => {
    ssh('exec sleep 10');
    const error = await failure('10.0.0.5', { timeoutMs: 1_000 });
    expect(error).toBeInstanceOf(ControllerCommandError);
    expect(error).toMatchObject({ timedOut: true, exitCode: null });
    keyGone();
  });

  it('ends when it is aborted, and does not start after that', async () => {
    ssh('exec sleep 10');
    const abort = new AbortController();
    const pending = failure('10.0.0.5', { signal: abort.signal });
    while (!existsSync(join(directory, 'started'))) await new Promise((resolve) => setTimeout(resolve, 10));
    const aborted = Date.now();
    abort.abort();
    expect(await pending).toMatchObject({ name: 'AbortError' });
    expect(Date.now() - aborted).toBeLessThan(7_000);
    keyGone();
    jest.mocked(pinnedHostKey).mockClear();
    expect(await failure('10.0.0.6', { signal: abort.signal })).toMatchObject({ name: 'AbortError' });
    expect(pinnedHostKey).not.toHaveBeenCalled();
  });

  it('ends when the controller sends more than a script of ours prints', async () => {
    ssh('exec yes');
    const error = await failure();
    expect(error).toBeInstanceOf(ControllerCommandError);
    expect(error).toMatchObject({ timedOut: false, exitCode: null });
    expect(error.output.length).toBeLessThan(300_000);
    keyGone();
  });

  it.each([
    ['authentication', 'root@10.0.0.5: Permission denied (publickey).', 255],
    ['host-key-changed', 'Host key verification failed.', 255],
    ['refused', 'ssh: connect to host 10.0.0.5 port 22: Connection refused', 255],
    ['unreachable', 'ssh: connect to host 10.0.0.5 port 22: No route to host', 255],
    ['connection-lost', 'client_loop: send disconnect: Broken pipe', 255],
    ['sudo', 'sudo: a password is required', 1],
  ])('says %s, and looks at the host key again next time', async (kind, stderr, code) => {
    const host = `${kind}.fixture.invalid`;
    ssh(`echo '${stderr}' >&2; exit ${code}`);
    const error = await failure(host);
    expect(error).toBeInstanceOf(WagoSshError);
    expect(error.failure).toBe(kind);
    keyGone();
    ssh('exit 0');
    await call(host);
    await call(host);
    expect(pinnedHostKey).toHaveBeenCalledTimes(2);
  });
});
