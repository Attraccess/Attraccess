import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { WagoManagedAccess } from '../access.entity';
import { MANAGEMENT_USERNAME } from '../provisioning/provision';
import { restoreManagementKey } from '../key';
import { isPrivateIpv4 } from '../../../../shared/private-address';
import {
  isPinnableHostKeyType,
  PINNABLE_HOST_KEY_SCAN_TYPES,
  PINNABLE_HOST_KEY_TYPES,
} from '../../../host/ssh-host-keys';
import { forgetVerifiedKey, rememberVerifiedKey, verifiedKey } from '../../../ssh/verified-keys';
import type { RuntimeStorageDiagnostic, RuntimeUpdateFailure } from '../../update/coordinator';
import { RuntimeUpdateError } from '../../update/coordinator';

/** Only fixed classifications and validated capacity figures leave the transport.
 * Raw stderr is bounded, inspected in memory, and never returned or logged.
 */
export function managedSshFailure(stderr: string, fallback: RuntimeUpdateFailure): RuntimeUpdateFailure {
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/.test(stderr)) return 'host_identity';
  if (/Permission denied \(publickey\)|Authentication failed/.test(stderr)) return 'authentication';
  if (/Could not open a connection to your authentication agent|Error connecting to agent/.test(stderr))
    return 'ssh_agent';
  if (/flock: (?:invalid|unrecognized) option.*['"]w['"]/.test(stderr)) return 'lock_tools';
  if (/codesys-active/.test(stderr)) return 'codesys_active';
  if (/codesys-boot-enabled/.test(stderr)) return 'codesys_boot_enabled';
  if (/runtime-identity-conflict|output-host-process-conflict/.test(stderr)) return 'writer_conflict';
  if (/io-ownership|io-permission|missing-register|serial device/.test(stderr)) return 'io_unavailable';
  if (/Insufficient .*storage|Invalid .*storage capacity|Insufficient checkpoint/.test(stderr)) return 'storage';
  if (/Incomplete or oversized runtime transfer/.test(stderr)) return 'transfer_size';
  if (/Runtime checksum mismatch/.test(stderr)) return 'transfer_checksum';
  if (/Runtime transfer receiver timed out/.test(stderr)) return 'transfer_timeout';
  if (/Runtime transfer receiver failed|head:.*(?:invalid|unrecognized) option/.test(stderr)) return 'receiver_tools';
  if (/Incompatible runtime platform|Unsupported.*firmware|Unsupported.*model/.test(stderr)) return 'incompatible';
  if (
    /Runtime load failed|Loaded image identity mismatch|Expected one runtime image|Runtime reference mismatch/.test(
      stderr,
    )
  )
    return 'load';
  if (
    /codesys-(active|boot-enabled)|Cannot verify CODESYS|io-ownership|io-permission|missing-register|Unsafe |hardware|host-io|serial device|output.writer/.test(
      stderr,
    )
  )
    return 'host_gate';
  return fallback;
}

/** Extract only our numeric capacity protocol. Surrounding stderr may hold secrets. */
export function managedSshStorageDiagnostics(stderr: string): RuntimeStorageDiagnostic[] {
  const diagnostics: RuntimeStorageDiagnostic[] = [];
  for (const line of stderr.split('\n')) {
    const match =
      /^Insufficient runtime storage: (\/[A-Za-z0-9_./-]{1,255}) requires ([0-9]{1,12}) KiB, available ([0-9]{1,12}) KiB$/.exec(
        line,
      );
    if (!match || match[1].split('/').includes('..')) continue;
    const requiredKiB = Number(match[2]),
      availableKiB = Number(match[3]);
    if (requiredKiB <= availableKiB) continue;
    diagnostics.push({ path: match[1], requiredKiB, availableKiB });
    if (diagnostics.length === 4) break;
  }
  return diagnostics;
}

/** Bounded process transport; never include subprocess output in errors/logs. */
export async function processOutput(
  command: string,
  args: string[],
  input: string,
  signal: AbortSignal,
  environment = {},
  file?: string | Buffer,
): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: { ...process.env, ...environment },
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: true,
    });
    const chunks: Buffer[] = [];
    const errors: Buffer[] = [];
    let errorBytes = 0;
    let bytes = 0;
    let failed = false;
    const stop = () => {
      failed = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        /* already exited */
      }
    };
    const timer = setTimeout(stop, 25 * 60_000).unref();
    signal.addEventListener('abort', stop, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 65_536) stop();
      else chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      errorBytes += chunk.length;
      if (errorBytes > 16_384) stop();
      else errors.push(chunk);
    });
    // A stdin error (EPIPE) only means the child closed its end first. ssh-keyscan
    // never reads stdin and can exit before end() shuts the pipe down, so killing
    // here turned a host-key mismatch into "offline". The exit status decides:
    // each consumer validates its own input (key, token, byte count, checksum).
    child.stdin.on('error', () => undefined);
    let stream: Readable | undefined;
    child.stdin.write(input, () => {
      if (file && !failed) {
        stream = typeof file === 'string' ? createReadStream(file) : Readable.from([file]);
        stream.on('error', stop);
        stream.pipe(child.stdin);
      } else child.stdin.end();
    });
    const done = (code: number | null) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      stream?.destroy();
      if (failed || code !== 0)
        reject(
          new RuntimeUpdateError(
            managedSshFailure(Buffer.concat(errors).toString('utf8'), file ? 'transfer' : 'offline'),
            managedSshStorageDiagnostics(Buffer.concat(errors).toString('utf8')),
          ),
        );
      else resolve(Buffer.concat(chunks).toString('utf8'));
    };
    child.once('error', () => done(null));
    child.once('close', done);
  });
}

/** Dedicated key-only agent per connection. Neither private keys nor passwords are
 * written to disk, inherited from the user's SSH agent, or placed in argv.
 */
export async function managedSsh(
  access: WagoManagedAccess,
  privateKey: string,
  header: string,
  signal: AbortSignal,
  file?: string | Buffer,
): Promise<string> {
  if (!/^[a-z-]+ [a-f0-9]{32}(?: [A-Za-z0-9:/@_.+=-]+){0,5}$/.test(header) || header.length > 1024)
    throw new Error('Invalid managed operation');
  if (!isPrivateIpv4(access.host)) throw new Error('Invalid managed target');
  const identity = restoreManagementKey(privateKey, access.keyFingerprint);
  const directory = await mkdtemp(join(tmpdir(), 'attraccess-managed-ssh-'));
  let agent: ReturnType<typeof spawn> | undefined;
  try {
    // The pinned fingerprint selects the one key commissioning confirmed; only its algorithm is offered to SSH. Ed25519
    // is scanned alone first: nearly every pin uses it, so the usual operation costs one extra key exchange, not three.
    let pinned = verifiedKey(access.host, access.fingerprint);
    for (const types of pinned ? [] : ['ed25519', PINNABLE_HOST_KEY_SCAN_TYPES]) {
      const full = types === PINNABLE_HOST_KEY_SCAN_TYPES;
      // ssh-keyscan fails when it gets no key; only the full scan's failure is reported as before.
      const scanned = await processOutput('ssh-keyscan', ['-T', '15', '-t', types, access.host], '', signal).catch(
        (error: unknown) => {
          if (full || signal.aborted) throw error;
          return '';
        },
      );
      const line = scanned.split('\n').find((entry) => {
        const fields = entry.trim().split(/\s+/);
        return (
          fields.length === 3 &&
          isPinnableHostKeyType(fields[1]) &&
          `SHA256:${createHash('sha256').update(Buffer.from(fields[2], 'base64')).digest('base64').replace(/=+$/, '')}` ===
            access.fingerprint
        );
      });
      if (!line) continue;
      const { algorithms } = PINNABLE_HOST_KEY_TYPES[line.trim().split(/\s+/)[1]];
      pinned = { knownHosts: `${line}\n`, algorithms };
      rememberVerifiedKey(access.host, access.fingerprint, pinned);
      break;
    }
    if (!pinned) throw new RuntimeUpdateError('host_identity');
    const knownHosts = join(directory, 'known_hosts'),
      publicKey = join(directory, 'identity.pub'),
      socket = join(directory, 'agent.sock');
    await writeFile(knownHosts, pinned.knownHosts, { mode: 0o600 });
    await writeFile(publicKey, identity.publicKey, { mode: 0o600 });
    // COMMAND mode makes the agent monitor its owner. The bounded watcher also
    // exits if the server is killed, so a crash cannot leave a permanent agent.
    agent = spawn(
      'ssh-agent',
      [
        '-a',
        socket,
        '-t',
        '1800',
        'sh',
        '-c',
        `n=0; while kill -0 ${process.pid} 2>/dev/null && test "$n" -lt 1500; do sleep 1; n=$((n + 1)); done`,
      ],
      { stdio: 'ignore', detached: true },
    );
    let agentFailed = false;
    agent.on('error', () => {
      agentFailed = true;
    });
    agent.on('exit', () => {
      agentFailed = true;
    });
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      if (agentFailed || attempt > 100) throw new RuntimeUpdateError('ssh_agent');
      if (
        await stat(socket)
          .then((value) => value.isSocket())
          .catch(() => false)
      )
        break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await processOutput('ssh-add', ['-t', '1800', '-'], privateKey, signal, { SSH_AUTH_SOCK: socket });
    return await processOutput(
      'ssh',
      [
        '-F',
        '/dev/null',
        '-i',
        publicKey,
        '-o',
        `IdentityAgent=${socket}`,
        '-o',
        'IdentitiesOnly=yes',
        '-o',
        'PreferredAuthentications=publickey',
        '-o',
        'PasswordAuthentication=no',
        '-o',
        'KbdInteractiveAuthentication=no',
        '-o',
        'BatchMode=yes',
        '-o',
        'ControlPath=none',
        '-o',
        'GlobalKnownHostsFile=/dev/null',
        '-o',
        `UserKnownHostsFile=${knownHosts}`,
        '-o',
        'StrictHostKeyChecking=yes',
        '-o',
        `HostKeyAlgorithms=${pinned.algorithms}`,
        '-o',
        'ConnectTimeout=15',
        '-o',
        'ServerAliveInterval=15',
        '-o',
        'ServerAliveCountMax=3',
        `${MANAGEMENT_USERNAME}@${access.host}`,
        'true',
      ],
      header + '\n',
      signal,
      {},
      file,
    );
  } catch (error) {
    forgetVerifiedKey(access.host, access.fingerprint);
    throw error;
  } finally {
    const ownedAgent = agent;
    if (ownedAgent?.pid) {
      try {
        process.kill(-ownedAgent.pid, 'SIGKILL');
      } catch {
        /* already exited */
      }
      await new Promise<void>((resolve) => {
        if (ownedAgent.exitCode !== null || ownedAgent.signalCode !== null) resolve();
        else ownedAgent.once('close', () => resolve());
      });
    }
    await rm(directory, { recursive: true, force: true });
  }
}
