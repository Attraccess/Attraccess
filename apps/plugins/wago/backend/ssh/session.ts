import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shellQuote } from './quote';
import { runtimeBundleStreamReceiver, scriptReceiver } from './stream-receiver';
import { pinnedHostKey } from './host-identity';
import { run } from './run';
import { forgetVerifiedKey, rememberVerifiedKey, verifiedKey } from './verified-keys';
import { classifySshStderr, WagoSshError } from './ssh-errors';

export type SshAuth = { password: string } | { privateKey: string };

/** A controller login, always pinned to one host key. A key login is always root. */
export interface SshTarget {
  host: string;
  fingerprint: string;
  user: string;
  auth: SshAuth;
}

export interface ScriptOptions {
  timeoutMs: number;
  /** A local file streamed to the script's stdin. */
  file?: string;
  signal?: AbortSignal;
}

/** A script that ran and failed. Its output is only searched for the fixed codes our scripts print. */
export class ControllerCommandError extends Error {
  constructor(
    readonly exitCode: number | null,
    readonly output: string,
    readonly timedOut = false,
  ) {
    super('The controller command failed.');
  }
}

const OPTIONS = [
  '-F',
  '/dev/null',
  '-o',
  'IdentityAgent=none',
  '-o',
  'ControlPath=none',
  '-o',
  'GlobalKnownHostsFile=/dev/null',
  '-o',
  'StrictHostKeyChecking=yes',
  '-o',
  'ConnectTimeout=15',
  '-o',
  'ServerAliveInterval=15',
  '-o',
  'ServerAliveCountMax=8',
];
const PASSWORD_OPTIONS = [
  '-o',
  'PubkeyAuthentication=no',
  '-o',
  'PreferredAuthentications=password',
  '-o',
  'KbdInteractiveAuthentication=no',
  '-o',
  'BatchMode=no',
  '-o',
  'NumberOfPasswordPrompts=1',
];
const KEY_OPTIONS = ['-o', 'PreferredAuthentications=publickey', '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes'];

/** One ssh call with the pinned host key; `command` null asks for the account's forced command. */
async function call(target: SshTarget, command: string | null, input: string, options: ScriptOptions): Promise<string> {
  options.signal?.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), 'attraccess-cc100-'));
  try {
    let pinned = verifiedKey(target.host, target.fingerprint);
    if (!pinned) {
      pinned = await pinnedHostKey(target.host, target.fingerprint);
      rememberVerifiedKey(target.host, target.fingerprint, pinned);
    }
    const knownHosts = join(directory, 'known_hosts');
    await writeFile(knownHosts, pinned.knownHosts, { mode: 0o600 });
    const args = [...OPTIONS, '-o', `HostKeyAlgorithms=${pinned.algorithms}`, '-o', `UserKnownHostsFile=${knownHosts}`];
    const env: Record<string, string> = {};
    if ('password' in target.auth) {
      const askpass = join(directory, 'askpass');
      await writeFile(askpass, '#!/bin/sh\nprintf \'%s\\n\' "$ATTRACCESS_SSH_PASSWORD"\n', { mode: 0o700 });
      args.push(...PASSWORD_OPTIONS);
      Object.assign(env, {
        SSH_ASKPASS: askpass,
        SSH_ASKPASS_REQUIRE: 'force',
        DISPLAY: 'attraccess',
        ATTRACCESS_SSH_PASSWORD: target.auth.password,
      });
    } else {
      const identity = join(directory, 'identity');
      await writeFile(identity, target.auth.privateKey, { mode: 0o600 });
      args.push(...KEY_OPTIONS, '-i', identity);
    }
    args.push(`${target.user}@${target.host}`);
    if (command !== null) args.push(command);
    const result = await run('ssh', args, {
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      env,
      file: options.file,
      input,
      maxOutputBytes: 262_144,
    });
    options.signal?.throwIfAborted();
    if (result.stopped === 'missing') throw new WagoSshError('tools-missing');
    if (result.code === 0) return result.stdout;
    const failure = classifySshStderr(result.stderr, result.code);
    if (failure) {
      forgetVerifiedKey(target.host, target.fingerprint);
      throw new WagoSshError(failure);
    }
    throw new ControllerCommandError(result.code, `${result.stdout}\n${result.stderr}`, result.stopped === 'timeout');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Runs a shell script as root on the controller and returns its output. The script travels on stdin, never on a command
 * line; a non-root account runs it through sudo.
 */
export async function runScript(target: SshTarget, script: string, options: ScriptOptions): Promise<string> {
  const sudo = target.user !== 'root';
  const password = 'password' in target.auth ? target.auth.password : '';
  return call(
    target,
    // With a file the script is the first line, and the file follows it; without one the script is all there is.
    `${sudo ? "sudo -S -p '' " : ''}sh -c ${shellQuote(options.file ? runtimeBundleStreamReceiver : scriptReceiver(Buffer.byteLength(script)))}`,
    `${sudo ? `${password}\n` : ''}${Buffer.from(script).toString('base64')}\n`,
    options,
  );
}

/** Sends one line to an account whose key is bound to a forced command, as releases before storage version 6 set up. */
export const sendLine = (target: SshTarget, line: string, options: ScriptOptions): Promise<string> =>
  call(target, null, `${line}\n`, options);
