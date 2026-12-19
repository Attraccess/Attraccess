import * as processTools from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { WagoService } from '../../controllers/service';
import { generateManagementKey } from '../../management/key';
import { WagoCommissioningService } from '../service';

type Family = 'ed25519' | 'ecdsa' | 'rsa';
type HostKey = { type: string; blob: string; fingerprint: string };

const host = '192.168.1.20';
const actual = jest.requireActual<typeof processTools>('node:child_process');
const realSpawn = actual.spawn;

/** Real host keys of every pinnable family, so the real ssh-keygen fingerprints them. */
function generateHostKeys(): Record<Family, HostKey> {
  const directory = mkdtempSync(join(tmpdir(), 'wago-pinned-host-keys-'));
  try {
    const generate = (family: Family, args: string[]): HostKey => {
      const path = join(directory, family);
      actual.execFileSync('ssh-keygen', ['-q', '-N', '', '-f', path, ...args]);
      const [type, blob] = readFileSync(`${path}.pub`, 'utf8').trim().split(/\s+/);
      const fingerprint = `SHA256:${createHash('sha256').update(Buffer.from(blob, 'base64')).digest('base64').replace(/=+$/, '')}`;
      return { type, blob, fingerprint };
    };
    return {
      ed25519: generate('ed25519', ['-t', 'ed25519']),
      ecdsa: generate('ecdsa', ['-t', 'ecdsa', '-b', '521']),
      rsa: generate('rsa', ['-t', 'rsa', '-b', '2048']),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const keyscanType = (type: string) =>
  type === 'ssh-ed25519' ? 'ed25519' : type.startsWith('ecdsa-sha2-') ? 'ecdsa' : type === 'ssh-rsa' ? 'rsa' : type;

/** What ssh-keyscan prints for `-t <types>`: only the served keys of the requested types, in any scan order. */
function keyscanOutput(args: string[], served: HostKey[]): string {
  const requested = args[args.indexOf('-t') + 1].split(',');
  const target = args.at(-1);
  return served
    .filter((key) => requested.includes(keyscanType(key.type)))
    .map((key) => `${target} ${key.type} ${key.blob}\n`)
    .join('');
}

type Fake = { code: number; stdout?: string };
/** A child whose stdin is a real stream (uploads pipe a file into it); `respond` runs once stdin ends. */
function fakeChild(respond: (input: Buffer) => Fake | Promise<Fake>) {
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: new PassThrough(),
    kill: jest.fn(),
    exitCode: null as number | null,
  });
  const input: Buffer[] = [];
  child.stdin.on('data', (chunk: Buffer) => input.push(chunk));
  child.stdin.on('end', () => {
    void Promise.resolve(respond(Buffer.concat(input))).then(({ code, stdout }) => {
      if (stdout) child.stdout.emit('data', Buffer.from(stdout));
      child.exitCode = code;
      child.emit('close', code);
    });
  });
  return child;
}

const cases = [
  ['ed25519', 'ssh-ed25519'],
  ['ecdsa', 'ecdsa-sha2-nistp521'],
  ['rsa', 'rsa-sha2-512,rsa-sha2-256'],
] as const;

describe('commissioning connections trust only the pinned host key', () => {
  const keys = generateHostKeys();
  afterEach(() => jest.restoreAllMocks());

  /**
   * Fakes the controller's ssh-keyscan (FW31 serves all three keys, or `served`) and the SSH client named by
   * `client`; ssh-keygen is the real tool. Returns each client invocation's arguments and the known_hosts it was given.
   */
  function fakeTools(
    client: 'ssh' | 'ssh-agent',
    knownHostsOf: (args: string[]) => string,
    clientOutput: string,
    served: HostKey[] = Object.values(keys),
  ) {
    const calls: { args: string[]; knownHosts: string }[] = [];
    jest.spyOn(actual, 'spawn').mockImplementation(((command: string, args: string[], options: never) => {
      if (command === 'ssh-keygen') return realSpawn(command, args, options);
      if (command === 'ssh-keyscan') return fakeChild(() => ({ code: 0, stdout: keyscanOutput(args, served) }));
      if (command === client) {
        calls.push({ args, knownHosts: readFileSync(knownHostsOf(args), 'utf8') });
        return fakeChild(() => ({ code: 0, stdout: clientOutput }));
      }
      throw new Error(`Unexpected fixture process ${command}`);
    }) as never);
    return calls;
  }

  it.each(cases)('copyTo uploads over SSH that trusts only the pinned %s key', async (family, algorithms) => {
    const option = (args: string[], name: string) => args.find((arg) => arg.startsWith(`${name}=`))?.split('=')[1];
    const calls = fakeTools('ssh', (args) => option(args, 'UserKnownHostsFile') as string, '');
    const directory = mkdtempSync(join(tmpdir(), 'wago-pinned-upload-'));
    try {
      const source = join(directory, 'bundle.tar');
      writeFileSync(source, Buffer.from('runtime bundle'));
      const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
      await service['copyTo'](
        host,
        keys[family].fingerprint,
        { username: 'root', password: 'fixture-only' },
        source,
        'true',
        () => undefined,
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
    expect(calls).toHaveLength(1);
    const [{ args, knownHosts }] = calls;
    expect(knownHosts).toBe(`${host} ${keys[family].type} ${keys[family].blob}\n`);
    expect(args.filter((arg) => arg.startsWith('HostKeyAlgorithms='))).toEqual([`HostKeyAlgorithms=${algorithms}`]);
    expect(args.filter((arg) => arg.startsWith('StrictHostKeyChecking='))).toEqual(['StrictHostKeyChecking=yes']);
  });

  it.each(cases)(
    'verifyManagementKey proves the key over SSH that trusts only the pinned %s key',
    async (family, algorithms) => {
      const nonce = 'c'.repeat(32);
      const identity = generateManagementKey();
      const calls = fakeTools(
        'ssh-agent',
        (args) => join(dirname(args[args.indexOf('-a') + 1]), 'known_hosts'),
        `${nonce}\n10001\n`,
      );
      const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
      await expect(
        service['verifyManagementKey'](
          { controllerId: 1, host, hostKeyFingerprint: keys[family].fingerprint },
          'operator',
          identity.privateKey,
          nonce,
          { timeoutMs: 5000, maxOutputBytes: 1000 },
        ),
      ).resolves.toMatchObject({ keyOnly: true, hostKeyFingerprint: keys[family].fingerprint, uid: 10001 });
      expect(calls).toHaveLength(1);
      const [{ args, knownHosts }] = calls;
      expect(knownHosts).toBe(`${host} ${keys[family].type} ${keys[family].blob}\n`);
      const ssh = args.at(-1) as string;
      expect(ssh.match(/HostKeyAlgorithms=[^' ]*/g)).toEqual([`HostKeyAlgorithms=${algorithms}`]);
      expect(ssh.match(/StrictHostKeyChecking=[^' ]*/g)).toEqual(['StrictHostKeyChecking=yes']);
    },
  );

  it('pins the RSA key of a controller without Ed25519 (FW28-like key set)', async () => {
    const option = (args: string[], name: string) => args.find((arg) => arg.startsWith(`${name}=`))?.split('=')[1];
    const calls = fakeTools('ssh', (args) => option(args, 'UserKnownHostsFile') as string, 'ok\n', [
      keys.ecdsa,
      keys.rsa,
    ]);
    const service = new WagoCommissioningService({} as PluginContext, {} as WagoService);
    await expect(
      service['run'](host, keys.rsa.fingerprint, { username: 'root', password: 'fixture-only' }, 'true'),
    ).resolves.toBe('ok\n');
    expect(calls[0].knownHosts).toBe(`${host} ${keys.rsa.type} ${keys.rsa.blob}\n`);
    expect(calls[0].args).toContain('HostKeyAlgorithms=rsa-sha2-512,rsa-sha2-256');
    expect(calls[0].args).toContain('StrictHostKeyChecking=yes');
  });
});
