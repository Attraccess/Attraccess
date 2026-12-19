import { ConflictException } from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from './process';
import { WagoSshError, type WagoSshFailure } from './ssh-errors';
import {
  isPinnableHostKeyType,
  PINNABLE_HOST_KEY_SCAN_TYPES,
  PINNABLE_HOST_KEY_TYPES,
  type HostKeyFamily,
} from '../../host/ssh-host-keys';

/**
 * Controller SSH host keys. CC100 FW31 (dropbear 2025.88) and FW32 (2025.89) offer Ed25519, ECDSA and RSA; FW28 (dropbear 2022.83) has
 * no Ed25519. The scan pins one key by its SHA-256 fingerprint, preferring Ed25519, then ECDSA, then RSA of at least
 * 2048 bits (RSA only with rsa-sha2-512/256 signatures). DSS is never used. Every later connection trusts exactly that
 * key with strict host-key checking.
 */

export type PinnedHostKey = {
  /** The single known_hosts line to write. */
  knownHosts: string;
  /** The `HostKeyAlgorithms` value that admits only this key. */
  algorithms: string;
};

/**
 * The key a commissioning session starts with. `placeholder` marks one of WAGO's public placeholder keys: it identifies
 * the connection only, and delivery replaces it with a key generated on the controller before anything else.
 */
export type ScannedHostKey = { fingerprint: string; family: HostKeyFamily; label: string; placeholder?: true };

/**
 * WAGO's public placeholder host keys from WAGO/cc100-firmware-sdk `ptxproj/projectroot/etc/dropbear/`. FW32 replaces
 * them at boot (`/usr/sbin/setup_ssh_keys`), but not on the first boot after a firmware update; FW31 has no such script
 * and keeps them. Commissioning replaces them itself (`host-key-replacement.ts`).
 */
export const WAGO_PLACEHOLDER_HOST_KEYS: ReadonlySet<string> = new Set([
  'SHA256:K1WQBPX6U6ANQnylvrza5bAXetM7KtYn6qj/x0PvZhM', // ed25519
  'SHA256:JCfoAJTiw+xsVN0MzlOimCGa1CgeK+fwKcxke1b9ME8', // ecdsa-sha2-nistp521
  'SHA256:Tq3usuUISJsOTfM2r1IQ47mOYhoeyCQpboolifZlxrw', // ssh-rsa (1039 bits)
  'SHA256:cO4Dul2b/QBV4TVuzO5V4p4mhz+dIEL3zrsZUxSm5sQ', // ssh-dss
]);

export function isPlaceholderHostKey(fingerprint: string | null | undefined): boolean {
  return !!fingerprint && WAGO_PLACEHOLDER_HOST_KEYS.has(fingerprint);
}

/** A scan failure with a fixed text; `failure` names the connection failure behind it, when there is one. */
export class WagoHostKeyScanError extends ConflictException {
  constructor(
    message: string,
    readonly failure?: WagoSshFailure,
  ) {
    super(message);
  }
}

const families = PINNABLE_HOST_KEY_TYPES;
const preference: HostKeyFamily[] = ['ed25519', 'ecdsa', 'rsa'];
const MIN_RSA_BITS = 2048;
const SSH_PORT = 22;

/** Names for the host-key algorithms a server may offer, for the "offered" list of the refusal message. */
function offeredLabel(algorithm: string): string {
  if (algorithm === 'ssh-dss') return 'DSS';
  if (algorithm === 'ssh-rsa' || algorithm.startsWith('rsa-sha2-')) return 'RSA';
  if (algorithm.startsWith('ecdsa-')) return 'ECDSA';
  if (algorithm === 'ssh-ed25519') return 'Ed25519';
  // Other names come from the server unauthenticated: never echo them.
  return 'other';
}

export type KeyLine = { line: string; type: string; bits: number; fingerprint: string };

/** One `ssh-keygen -lf` line per known_hosts line, in order: `<bits> SHA256:<hash> <comment> (<TYPE>)`. */
export async function fingerprintLines(lines: string[]): Promise<KeyLine[]> {
  if (!lines.length) return [];
  const dir = await mkdtemp(join(tmpdir(), 'attraccess-cc100-'));
  const knownHosts = join(dir, 'known_hosts');
  try {
    await writeFile(knownHosts, lines.map((line) => `${line}\n`).join(''), { mode: 0o600 });
    const output = await runProcess('ssh-keygen', ['-lf', knownHosts, '-E', 'sha256'], undefined, undefined, {
      timeoutMs: 5_000,
      maxOutputBytes: 8192,
    });
    const results = output.split('\n').filter(Boolean);
    if (results.length !== lines.length)
      throw new ConflictException('the controller did not provide a supported SSH host key');
    return results.map((result, index) => {
      const match = /^(\d+) (SHA256:[A-Za-z0-9+/=]+) /.exec(result);
      if (!match) throw new ConflictException('the controller did not provide a supported SSH host key');
      return { line: lines[index], type: lines[index].split(' ')[1], bits: Number(match[1]), fingerprint: match[2] };
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The host keys of the accepted families the controller serves, fingerprinted. */
async function scanKeys(host: string, types = PINNABLE_HOST_KEY_SCAN_TYPES): Promise<KeyLine[]> {
  const output = await runProcess('ssh-keyscan', ['-T', '15', '-t', types, host], undefined, undefined, {
    timeoutMs: 20_000,
    maxOutputBytes: 65_536,
  });
  const lines = output.split('\n').filter((line) => {
    const fields = line.split(' ');
    return (
      fields.length === 3 &&
      fields[0] === host &&
      isPinnableHostKeyType(fields[1]) &&
      /^[A-Za-z0-9+/=]+$/.test(fields[2])
    );
  });
  return fingerprintLines(lines);
}

/** ssh-keyscan exits non-zero when it got no key; only a missing OpenSSH client is a failure of its own. */
export async function scanKeysOrNone(host: string, types?: string): Promise<KeyLine[]> {
  try {
    return await scanKeys(host, types);
  } catch (error) {
    if (error instanceof WagoSshError) throw error;
    return [];
  }
}

/** A KEXINIT host-key algorithm that a key Attraccess pins would be used with. */
function isPinnableAlgorithm(algorithm: string): boolean {
  return algorithm === 'ssh-ed25519' || algorithm.startsWith('ecdsa-sha2-nistp') || algorithm.startsWith('rsa-sha2-');
}

export function isAcceptable(key: KeyLine): boolean {
  const family = families[key.type]?.family;
  return !!family && (family !== 'rsa' || key.bits >= MIN_RSA_BITS);
}

/** What answers on port 22 and, for SSH servers, the host-key algorithms its first key exchange offers. */
export type SshProbe = { offered: string[] | null };

/**
 * Connects once to port 22 to tell "unreachable", "refused" and "not SSH" apart before scanning, and reads the
 * server's KEXINIT host-key algorithm list. Only bounded, parsed values leave this function.
 */
export function probeSshServer(host: string, port = SSH_PORT, timeoutMs = 15_000): Promise<SshProbe> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    let buffer = Buffer.alloc(0);
    let banner = false;
    let connected = false;
    let settled = false;
    const finish = (error: Error | null, result?: SshProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(result as SshProbe);
    };
    const notSsh = () =>
      new WagoHostKeyScanError(
        `Something answered on port 22 at ${host}, but it is not an SSH server. Check the controller's IP address.`,
        'connection-lost',
      );
    const timer = setTimeout(
      () => finish(banner ? null : connected ? notSsh() : unreachable(host), { offered: null }),
      timeoutMs,
    );
    socket.on('connect', () => {
      connected = true;
      socket.write('SSH-2.0-Attraccess_probe\r\n');
    });
    socket.on('error', (error: NodeJS.ErrnoException) =>
      finish(
        error.code === 'ECONNREFUSED'
          ? new WagoHostKeyScanError(
              `The controller at ${host} refused the connection on port 22: SSH is disabled or not running. Enable SSH on the controller (WBM › Ports and Services › SSH) and try again.`,
              'refused',
            )
          : banner
            ? null
            : connected
              ? notSsh()
              : unreachable(host),
        { offered: null },
      ),
    );
    socket.on('close', () => finish(banner ? null : notSsh(), { offered: null }));
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > 65_536) return finish(banner ? null : notSsh(), { offered: null });
      if (!banner) {
        // RFC 4253 4.2: other lines may precede the identification; it must come within the first lines.
        for (;;) {
          const end = buffer.indexOf('\n');
          if (end < 0) {
            if (buffer.length > 255) finish(notSsh());
            return;
          }
          const line = buffer.subarray(0, end).toString('latin1');
          buffer = buffer.subarray(end + 1);
          if (line.startsWith('SSH-')) {
            if (!/^SSH-(?:2\.0|1\.99)-/.test(line)) return finish(notSsh());
            banner = true;
            break;
          }
        }
      }
      const offered = kexinitHostKeyAlgorithms(buffer);
      if (offered !== undefined) finish(null, { offered });
    });
  });
}

function unreachable(host: string) {
  return new WagoHostKeyScanError(
    `The controller at ${host} did not answer on SSH port 22 (no route or timed out). Check its power, cable and IP address.`,
    'unreachable',
  );
}

/** Parses the server's first binary packet: undefined while incomplete, null when it is not a readable KEXINIT. */
export function kexinitHostKeyAlgorithms(packet: Buffer): string[] | null | undefined {
  if (packet.length < 5) return undefined;
  const length = packet.readUInt32BE(0);
  if (length < 2 || length > 35_000) return null;
  if (packet.length < 4 + length) return undefined;
  const payload = packet.subarray(5, 4 + length - packet[4]);
  if (payload[0] !== 20 || payload.length < 17 + 8) return null;
  let offset = 17;
  const nameList = () => {
    if (offset + 4 > payload.length) return null;
    const size = payload.readUInt32BE(offset);
    if (offset + 4 + size > payload.length) return null;
    const value = payload.subarray(offset + 4, offset + 4 + size).toString('latin1');
    offset += 4 + size;
    return value;
  };
  if (nameList() === null) return null;
  const hostKeys = nameList();
  if (hostKeys === null || !/^[\x21-\x7e]*$/.test(hostKeys)) return null;
  return hostKeys ? hostKeys.split(',').slice(0, 32) : [];
}

/**
 * Scans the controller once for commissioning: the key to pin and a message for every way that can fail. Failures
 * are `WagoHostKeyScanError` or `WagoSshError` with fixed texts; subprocess output never reaches them.
 */
export async function scanHostKey(host: string, probe = probeSshServer): Promise<ScannedHostKey> {
  const { offered } = await probe(host);
  let keys: KeyLine[];
  try {
    keys = await scanKeys(host);
  } catch (error) {
    if (error instanceof WagoSshError) throw error;
    // ssh-keyscan exits non-zero when it got no key. Only call that "no acceptable key" when the key exchange showed
    // what the server offers and none of it is acceptable; otherwise the scan itself went wrong.
    if (!offered) throw error;
    if (offered.some(isPinnableAlgorithm)) throw new WagoSshError('connection-lost');
    keys = [];
  }
  // A genuine key wins. Firmware 32 replaces the RSA key one restart after the others, so a genuine Ed25519 or ECDSA
  // key is pinned while the RSA key is still a placeholder. Delivery leaves that RSA key alone: it is never trusted,
  // and the firmware replaces it on its next start.
  const genuine = preferredKey(keys.filter((key) => !isPlaceholderHostKey(key.fingerprint)));
  if (genuine) return genuine;
  // Only WAGO's placeholders: the session starts on one, and delivery replaces it before anything else.
  const placeholder = preferredKey(keys.filter((key) => isPlaceholderHostKey(key.fingerprint)));
  if (placeholder) return { ...placeholder, placeholder: true };
  const offers = [
    ...new Set([
      ...(offered ?? []).map(offeredLabel),
      ...keys.map((key) => (families[key.type]?.family === 'rsa' ? `RSA-${key.bits}` : offeredLabel(key.type))),
    ]),
  ];
  // An RSA key the scan measured replaces the bare "RSA" the key exchange advertised.
  const labels = offers.some((label) => label.startsWith('RSA-')) ? offers.filter((label) => label !== 'RSA') : offers;
  throw new WagoHostKeyScanError(
    `The controller offers no SSH host key Attraccess accepts (offered: ${labels.join(', ') || 'none'}). Supported: Ed25519, ECDSA, RSA ≥ 2048 bits.`,
  );
}

/** The acceptable key of the preferred family: Ed25519, then ECDSA, then RSA of at least 2048 bits. */
export function preferredKey(keys: KeyLine[]): ScannedHostKey | null {
  const accepted = keys.filter(isAcceptable);
  for (const family of preference) {
    const key = accepted.find((candidate) => families[candidate.type].family === family);
    if (key) return { fingerprint: key.fingerprint, family, label: families[key.type].label };
  }
  return null;
}

/**
 * ssh-keyscan rounds for a pinned key. Ed25519 first, alone: every pin from before ECDSA/RSA support and every FW31
 * controller uses it, so the usual connection costs one key exchange. The last round rescans every type so that one
 * dropped connection in an earlier round is not mistaken for a changed key.
 */
const PINNED_SCAN_ROUNDS = ['ed25519', 'ecdsa,rsa', PINNABLE_HOST_KEY_SCAN_TYPES];

/**
 * The pinned key for a later connection: the scanned key whose fingerprint is the pinned one, and the single host-key
 * algorithm that admits it. A missing or different key is refused before any credential is sent. Failures are
 * `WagoSshError`s: "host key changed" only when the controller served keys and none is the pinned one; a controller that
 * serves no key at all is unreachable, refuses the connection or dropped it.
 */
export async function pinnedHostKey(
  host: string,
  expectedFingerprint: string,
  probe = probeSshServer,
): Promise<PinnedHostKey> {
  let served = false;
  for (const [round, types] of PINNED_SCAN_ROUNDS.entries()) {
    // The confirming rescan only runs when earlier rounds saw keys, none of them the pinned one.
    if (round === PINNED_SCAN_ROUNDS.length - 1 && !served) break;
    const keys = await scanKeysOrNone(host, types);
    served ||= keys.length > 0;
    const key = keys.find((candidate) => candidate.fingerprint === expectedFingerprint);
    if (key) {
      if (!isAcceptable(key)) throw new WagoSshError('host-key-changed');
      return { knownHosts: `${key.line}\n`, algorithms: families[key.type].algorithms };
    }
  }
  if (!served) throw new WagoSshError(await noKeyFailure(host, probe));
  throw new WagoSshError('host-key-changed');
}

/** Why a controller that served no host key could not be reached: the probe tells the connection failures apart. */
async function noKeyFailure(host: string, probe: (host: string) => Promise<SshProbe>): Promise<WagoSshFailure> {
  try {
    await probe(host);
    return 'connection-lost';
  } catch (error) {
    return error instanceof WagoHostKeyScanError && error.failure ? error.failure : 'unreachable';
  }
}
