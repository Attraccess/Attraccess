import * as processes from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { generateManagementKey } from '../../../management/key';
import { WagoManagedAccess } from '../access.entity';
import { managedSsh } from './ssh';

type Family = 'ed25519' | 'ecdsa' | 'rsa';
type HostKey = { type: string; blob: string; fingerprint: string };

const actualSpawn = jest.requireActual<typeof processes>('node:child_process').spawn;
const host = '10.77.0.8';
const token = 'd'.repeat(32);

/** Real host keys of every pinnable family. */
function generateHostKeys(): Record<Family, HostKey> {
  const directory = mkdtempSync(join(tmpdir(), 'wago-managed-host-keys-'));
  try {
    const generate = (family: Family, args: string[]): HostKey => {
      const path = join(directory, family);
      processes.execFileSync('ssh-keygen', ['-q', '-N', '', '-f', path, ...args]);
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

describe('managed SSH trusts only the pinned host key', () => {
  const keys = generateHostKeys();
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['ed25519', 'ssh-ed25519'],
    ['ecdsa', 'ecdsa-sha2-nistp521'],
    ['rsa', 'rsa-sha2-512,rsa-sha2-256'],
  ] as const)('writes only the pinned %s key and admits only its algorithm', async (family, algorithms) => {
    const identity = generateManagementKey();
    const ssh: { args: string[]; knownHosts: string }[] = [];
    jest.spyOn(jest.requireActual<typeof processes>('node:child_process'), 'spawn').mockImplementation(((
      command: string,
      args: string[],
      options: processes.SpawnOptions,
    ) => {
      if (command === 'ssh-keyscan') {
        // Only the served keys of the requested `-t` types, as the real scanner prints them.
        const requested = args[args.indexOf('-t') + 1].split(',');
        const output = Object.values(keys)
          .filter((key) => requested.includes(keyscanType(key.type)))
          .map((key) => `${args.at(-1)} ${key.type} ${key.blob}\n`)
          .join('');
        return actualSpawn(process.execPath, ['-e', 'process.stdout.write(process.argv[1])', output], options);
      }
      if (command === 'ssh') {
        const knownHosts = args.find((arg) => arg.startsWith('UserKnownHostsFile='))?.split('=')[1] as string;
        expect(dirname(knownHosts)).toBe(dirname(args[args.indexOf('-i') + 1]));
        ssh.push({ args, knownHosts: readFileSync(knownHosts, 'utf8') });
        return actualSpawn(
          process.execPath,
          ['-e', 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write("ok"))'],
          options,
        );
      }
      return actualSpawn(command, args, options);
    }) as typeof processes.spawn);
    const target = {
      host,
      fingerprint: keys[family].fingerprint,
      keyFingerprint: identity.fingerprint,
    } as WagoManagedAccess;

    await expect(managedSsh(target, identity.privateKey, `proof ${token}`, new AbortController().signal)).resolves.toBe(
      'ok',
    );
    expect(ssh).toHaveLength(1);
    const [{ args, knownHosts }] = ssh;
    expect(knownHosts).toBe(`${host} ${keys[family].type} ${keys[family].blob}\n`);
    expect(args.filter((arg) => arg.startsWith('HostKeyAlgorithms='))).toEqual([`HostKeyAlgorithms=${algorithms}`]);
    expect(args.filter((arg) => arg.startsWith('StrictHostKeyChecking='))).toEqual(['StrictHostKeyChecking=yes']);
  });
});
