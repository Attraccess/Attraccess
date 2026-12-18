import * as processTools from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { WagoCommissioningService, shellQuote } from '../service';
import { WagoService } from '../../controllers/service';
import { generateManagementKey } from '../../management/key';
import { MANAGEMENT_INSPECTION_COMMAND, parseManagementInspection } from '../../management/inspection';
import { WagoManagementProvider } from '../../management/provider';
import { LOW_STORAGE_FALLBACK_MARKER } from '../../runtime/install';

describe('commissioning SSH transport boundaries', () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['dropbear_2025.88', 0, 'supported'],
    ['dropbear_2025.89', 0, 'supported'],
    ['dropbear_2026.1', 0, 'UNSUPPORTED'],
    ['dropbear_2025.88', 1, 'rejected'],
  ])(
    'observes a non-root connection peer %s only after successful pinned SSH (exit %s)',
    async (version, exit, support) => {
      const key = generateManagementKey();
      const host = '192.0.2.1';
      const observation = 'BEGIN=1\nMODEL=cc100\nFW=31\nUID=1004\nSSH=dropbear\nSSH=dropbear\nEND=1\n';
      jest.spyOn(jest.requireActual<typeof processTools>('node:child_process'), 'spawn').mockImplementation(((
        command: string,
        args: string[],
      ) => {
        const child = Object.assign(new EventEmitter(), {
          stdout: new EventEmitter(),
          stderr: new EventEmitter(),
          kill: jest.fn(),
          stdin: Object.assign(new EventEmitter(), {
            end: () => {
              if (command === 'ssh-keyscan') child.stdout.emit('data', `${host} ${key.publicKey}\n`);
              else if (command === 'ssh-keygen') child.stdout.emit('data', `256 ${key.fingerprint} fixture\n`);
              else if (command === 'ssh') {
                expect(args).toContain('-v');
                expect(args).toContain('operator@192.0.2.1');
                expect(args).toContain('StrictHostKeyChecking=yes');
                expect(args.join(' ')).not.toContain('/exe');
                child.stderr.emit(
                  'data',
                  Buffer.from(`debug1: Remote protocol version 2.0, remote software version ${version}\r\n`),
                );
                child.stdout.emit('data', observation);
              } else throw new Error('Unexpected fixture process');
              child.emit('close', command === 'ssh' ? exit : 0);
            },
          }),
        });
        return child;
      }) as never);
      const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
      const result = service['run'](
        host,
        key.fingerprint,
        { username: 'operator', password: 'fixture-only' },
        MANAGEMENT_INSPECTION_COMMAND,
      );
      if (exit) await expect(result).rejects.toThrow();
      else {
        const parsed = parseManagementInspection(await result);
        const provider = new WagoManagementProvider({ execute: jest.fn(), verifyNewKeyConnection: jest.fn() });
        expect(provider.qualify(parsed, 'key_only').support).toBe(support);
        expect(provider.qualify(parsed, 'baseline').support).toBe('UNSUPPORTED');
      }
    },
  );

  it('preserves nested POSIX quotes and the complete management inspection script', () => {
    const command = `printf '%s\\n' 'value=quoted' | awk '/^value=/ {print $0}'`;
    expect(processTools.execFileSync('/bin/sh', ['-c', `sh -c ${shellQuote(command)}`], { encoding: 'utf8' })).toBe(
      'value=quoted\n',
    );
    expect(() =>
      processTools.execFileSync('/bin/sh', ['-n', '-c', `sh -c ${shellQuote(MANAGEMENT_INSPECTION_COMMAND)}`]),
    ).not.toThrow();
  });

  it('loads a generated identity into a dedicated TTL agent from memory only', async () => {
    const key = generateManagementKey();
    const directory = await mkdtemp(join(tmpdir(), 'wago-agent-fixture-'));
    try {
      const output = processTools.execFileSync(
        'ssh-agent',
        ['-t', '30', '-a', join(directory, 'socket'), 'sh', '-c', 'ssh-add -t 30 - >/dev/null 2>&1 && ssh-add -L'],
        {
          input: key.privateKey,
          encoding: 'utf8',
          timeout: 5000,
        },
      );
      expect(output).toContain(key.publicKey);
      expect((await readdir(directory)).filter((name) => name !== 'socket')).toEqual([]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('keeps private material off disk and argv while proving only the generated key', async () => {
    const key = generateManagementKey(),
      nonce = 'a'.repeat(32);
    const host = '192.0.2.1'; // Mock only: every process invocation below is intercepted.
    let captured: string[] = [];
    jest.spyOn(jest.requireActual<typeof processTools>('node:child_process'), 'spawn').mockImplementation(((
      command: string,
      args: string[],
    ) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill: jest.fn(),
        stdin: Object.assign(new EventEmitter(), {
          end: jest.fn((input?: string) => {
            void (async () => {
              if (command === 'ssh-keyscan') child.stdout.emit('data', `${host} ${key.publicKey}\n`);
              else if (command === 'ssh-keygen') child.stdout.emit('data', `256 ${key.fingerprint} fixture\n`);
              else if (command === 'ssh-agent') {
                captured = args;
                expect(input).toBe(key.privateKey);
                expect(JSON.stringify(args)).not.toContain(key.privateKey);
                const directory = dirname(args[args.indexOf('-a') + 1]);
                expect((await readdir(directory)).sort()).toEqual(['identity.pub', 'known_hosts']);
                expect(await readFile(join(directory, 'identity.pub'), 'utf8')).toBe(key.publicKey);
                child.stdout.emit('data', `${nonce}\n10001\n`);
              } else throw new Error('Unexpected process');
              child.emit('close', 0);
            })().catch(() => child.emit('close', 1));
          }),
        }),
      });
      return child;
    }) as never);
    const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
    const proof = await service['verifyManagementKey'](
      { controllerId: 1, host, hostKeyFingerprint: key.fingerprint },
      'operator',
      key.privateKey,
      nonce,
      { timeoutMs: 1000, maxOutputBytes: 1000 },
    );
    expect(proof).toMatchObject({ keyOnly: true, keyFingerprint: key.fingerprint, uid: 10001, nonce });
    expect(captured.join(' ')).toContain('PasswordAuthentication=no');
    expect(captured.join(' ')).toContain('IdentitiesOnly=yes');
  });

  it.each([
    [`${LOW_STORAGE_FALLBACK_MARKER}\nRuntime container started; readiness unverified; recovery journal retained\n`, 1],
    ['Runtime container started; readiness unverified; recovery journal retained\n', 0],
  ])(
    'logs on the server when the installation fell back to replacing before loading (%#)',
    async (output, warnings) => {
      const warn = jest.fn();
      const service = new WagoCommissioningService({ logger: { warn } } as unknown as PluginContext, {} as WagoService);
      jest.spyOn(service as never, 'sudoRun').mockResolvedValue(output as never);
      await expect(
        service['sudoRunScript']('192.0.2.1', 'SHA256:fixture', { username: 'root', password: 'fixture-only' }, 'true'),
      ).resolves.toBe(output);
      expect(warn).toHaveBeenCalledTimes(warnings);
      if (warnings)
        expect(warn.mock.calls[0][0]).toContain('previous runtime was removed before the new image was loaded');
    },
  );
});

describe('commissioning SSH with ECDSA and RSA host keys', () => {
  afterEach(() => jest.restoreAllMocks());
  const host = '192.0.2.9';
  const keys = {
    ed25519: {
      line: `${host} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDAgkDen7MoWHDyyoWQXHPJjvkhMeDOoJN/gDqlXhmLx`,
      bits: 256,
    },
    ecdsa: { line: `${host} ecdsa-sha2-nistp521 AAAAE2VjZHNhLXNoYTItbmlzdHA1MjEAAAAIbmlzdHA1MjEAAACFBAGG`, bits: 521 },
    rsa: { line: `${host} ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7`, bits: 2048 },
  };
  const fingerprints = { ed25519: 'SHA256:pinnedEd25519', ecdsa: 'SHA256:pinnedEcdsa', rsa: 'SHA256:pinnedRsa' };

  /** Fake OpenSSH tools: the scan offers all three keys; ssh fails with `stderr` and `exit` when given. */
  function fakeTools(sshCalls: string[][], ssh: { exit: number; stderr?: string } = { exit: 0 }) {
    jest.spyOn(jest.requireActual<typeof processTools>('node:child_process'), 'spawn').mockImplementation(((
      command: string,
      args: string[],
    ) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        kill: jest.fn(),
        stdin: Object.assign(new EventEmitter(), {
          end: () => {
            void (async () => {
              if (command === 'ssh-keyscan')
                child.stdout.emit(
                  'data',
                  Object.values(keys)
                    .map((key) => `${key.line}\n`)
                    .join(''),
                );
              else if (command === 'ssh-keygen') {
                const lines = (await readFile(args[1], 'utf8')).split('\n').filter(Boolean);
                const families = Object.keys(keys) as (keyof typeof keys)[];
                child.stdout.emit(
                  'data',
                  lines
                    .map((line) => {
                      const family = families.find((name) => keys[name].line === line) as keyof typeof keys;
                      return `${keys[family].bits} ${fingerprints[family]} ${host} (X)\n`;
                    })
                    .join(''),
                );
              } else if (command === 'ssh') {
                sshCalls.push(args);
                const knownHosts =
                  args[args.indexOf(args.find((arg) => arg.startsWith('UserKnownHostsFile='))!)].split('=')[1];
                sshCalls.push([await readFile(knownHosts, 'utf8')]);
                if (ssh.stderr) child.stderr.emit('data', Buffer.from(ssh.stderr));
                if (!ssh.exit) child.stdout.emit('data', 'ok\n');
              } else throw new Error('Unexpected fixture process');
              child.emit('close', command === 'ssh' ? ssh.exit : 0);
            })();
          },
        }),
      });
      return child;
    }) as never);
  }

  it.each([
    ['ed25519', 'HostKeyAlgorithms=ssh-ed25519'],
    ['ecdsa', 'HostKeyAlgorithms=ecdsa-sha2-nistp521'],
    ['rsa', 'HostKeyAlgorithms=rsa-sha2-512,rsa-sha2-256'],
  ] as const)('trusts only the pinned %s key with strict checking', async (family, algorithms) => {
    const calls: string[][] = [];
    fakeTools(calls);
    const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
    await expect(
      service['run'](host, fingerprints[family], { username: 'root', password: 'fixture-only' }, 'true'),
    ).resolves.toBe('ok\n');
    const [args, [knownHosts]] = calls;
    expect(args).toContain(algorithms);
    expect(args).toContain('StrictHostKeyChecking=yes');
    expect(args.join(' ')).not.toMatch(/HostKeyAlgorithms=ssh-rsa|HostKeyAlgorithms=[^ ]*ssh-rsa(?:,|$)/);
    expect(knownHosts).toBe(`${keys[family].line}\n`);
  });

  it.each([
    ['root@192.0.2.9: Permission denied (publickey,password).\n', 255, 'rejected the SSH username or password'],
    ['[sudo] password for admin: Sorry, try again.\nsecret-stderr-line\n', 1, 'could not run commands with sudo'],
    ['Connection closed by 192.0.2.9 port 22\nsecret-stderr-line\n', 255, 'connection to the controller was lost'],
  ])('reports %j with a fixed text and no subprocess output', async (stderr, exit, text) => {
    fakeTools([], { exit, stderr });
    const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
    const error = await service['sudoRun'](host, fingerprints.ecdsa, { username: 'admin', password: 'hunter2' }, 'true')
      .then(() => null)
      .catch((caught: Error) => caught);
    expect(error?.message).toContain(text);
    expect(error?.message).not.toMatch(/secret-stderr-line|192\.0\.2\.9|hunter2|admin/);
  });
});
