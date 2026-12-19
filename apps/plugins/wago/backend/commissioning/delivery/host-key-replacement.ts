import { createHash } from 'node:crypto';
import { isPlaceholderHostKey, preferredKey, type KeyLine, type ScannedHostKey } from './host-identity';

/**
 * Replaces WAGO's public placeholder SSH host keys on a CC100 during delivery, so the operator never has to restart the
 * controller or run dropbearkey. Firmware 04.09.01(31) never replaces them; 04.10.06(32) does on a regular start, but
 * not on the first start after a firmware update (and the RSA key one start after the others).
 *
 * The placeholder keys are public, so the connection that replaces them cannot be authenticated by its host key: that
 * one connection is first-key trust, like the isolated-service-connection confirmation that precedes it. To keep that
 * window small, it runs right after the identity check and before preparation, runtime, enrollment credentials or
 * managed access. The new key is read from its file over that session, the controller then serves it, and every later
 * connection is pinned to exactly that key. A key that does not match is refused.
 */

/** The controller's identifier, derived from its pinned host key. */
export function hardwareIdFor(fingerprint: string): string {
  return `cc100-${createHash('sha256').update(fingerprint).digest('hex').slice(0, 16)}`;
}

export const PLACEHOLDER_IDENTITY_DETAIL =
  "The controller still uses WAGO's public factory SSH key. Connect only this controller to an isolated service network and check its CC100 label; installation then replaces the key automatically.";
export const PLATFORM_ON_FACTORY_KEY_REFUSAL =
  "The controller still uses WAGO's public factory SSH key. Select Install runtime first: installation replaces the key before it changes anything else on the controller.";
export const PLACEHOLDER_TRUSTED_INVENTORY_REFUSAL =
  "The controller still uses WAGO's public factory SSH key, which no record can confirm. Connect only this controller to an isolated service network and select Use this controller; installation replaces the key automatically.";

/** The host-key files Dropbear loads on a CC100, by the ssh-keyscan type that serves them. */
export const DROPBEAR_HOST_KEY_TYPES = ['ed25519', 'ecdsa', 'rsa'] as const;
export type DropbearHostKeyType = (typeof DROPBEAR_HOST_KEY_TYPES)[number];

export const HOST_KEY_REPLACEMENT_STEP = "Replacing the controller's factory SSH key";
export const HOST_KEY_REPLACEMENT_DETAIL =
  "The controller still uses WAGO's public factory SSH key. Attraccess creates a new key on the controller and pins it.";
/** Checkpoint after a replacement, so a later failure is not reported as stopping during the key replacement. */
export const HOST_KEY_REPLACED_STEP = "Controller's factory SSH key replaced";
export const HOST_KEY_REPLACED_DETAIL = 'The controller now uses its own SSH key, which Attraccess pinned.';

/** The operator-facing failure; never contains controller output. */
export const HOST_KEY_REPLACEMENT_FAILED =
  "The controller's factory SSH key could not be replaced. Check that the controller is on and reachable, then retry installation. If it keeps failing, restart the controller and retry.";
export const HOST_KEY_REPLACEMENT_MISMATCH =
  'After the SSH key was replaced, the controller served a different key than the one it created. Another device may be using its address. Check the network and the IP address, then retry installation.';

const KEY_LINE = /^(ed25519|ecdsa|rsa) ((?:ssh-ed25519|ecdsa-sha2-nistp(?:256|384|521)|ssh-rsa) [A-Za-z0-9+/=]+)$/;

/** Prints `<type> <public key>` for every host-key file there is. Read-only. */
export function hostKeyListScript(root = ''): string {
  return `set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
dir=${root}/etc/dropbear
command -v dropbearkey >/dev/null
for type in ${DROPBEAR_HOST_KEY_TYPES.join(' ')}; do
  file="$dir/dropbear_\${type}_host_key"
  test -f "$file" && test ! -L "$file" || continue
  key=$(dropbearkey -y -f "$file" 2>/dev/null | awk '/^(ssh-|ecdsa-)/ { print $1 " " $2; exit }')
  test -n "$key" && printf '%s %s\\n' "$type" "$key"
done
printf 'END\\n'
`;
}

/**
 * Creates a fresh key for each named type next to its file and only then moves it in place, so a failed or interrupted
 * run never leaves Dropbear without a key. Prints the new keys like `hostKeyListScript`.
 */
export function hostKeyRegenerationScript(types: readonly DropbearHostKeyType[], root = ''): string {
  if (!types.length || types.some((type) => !DROPBEAR_HOST_KEY_TYPES.includes(type)))
    throw new Error('Invalid host key types');
  const options: Record<DropbearHostKeyType, string> = { ed25519: '', ecdsa: '-s 256', rsa: '-s 3072' };
  return `set -eu
PATH=/usr/sbin:/usr/bin:/sbin:/bin
umask 077
dir=${root}/etc/dropbear
command -v dropbearkey >/dev/null
${types
  .map(
    (type) => `file="$dir/dropbear_${type}_host_key"
test ! -L "$file"
rm -f "$file.new" "$file.new.pub"
dropbearkey -t ${type} ${options[type]} -f "$file.new" >/dev/null 2>&1
test -s "$file.new"
chmod 0400 "$file.new"
sync
mv "$file.new" "$file"
rm -f "$file.new.pub"`,
  )
  .join('\n')}
sync
${hostKeyListScript(root).replace(/^set -eu\nPATH=[^\n]*\n/, '')}`;
}

/**
 * Restarts Dropbear so it serves the new keys, from a detached process: the restart may end the SSH session that asked
 * for it. A restart over SSH has left FW31 without any SSH daemon although it reported success, so only a daemon that
 * listens counts, and the controller restarts when Dropbear does not come back: SSH always returns.
 */
export function hostKeyReloadScript(root = ''): string {
  const worker = `listening() { cat ${root}/proc/net/tcp ${root}/proc/net/tcp6 2>/dev/null | awk '$4 == "0A" && $2 ~ /:0016$/ { found=1 } END { exit !found }'; }
comes_up() { n=0; while test "$n" -lt 6; do sleep 2; if listening && sleep 3 && listening; then return 0; fi; n=$((n + 1)); done; return 1; }
sleep 2
${root}/etc/init.d/dropbear restart </dev/null >/dev/null 2>&1 7>&- 9>&- || :
comes_up && exit 0
rm -f ${root}/var/run/dropbear.pid
${root}/etc/init.d/dropbear start </dev/null >/dev/null 2>&1 7>&- 9>&- || :
comes_up && exit 0
sync
${root}/sbin/reboot`;
  return `set -eu
test -x ${root}/etc/init.d/dropbear
detach=''; if command -v setsid >/dev/null 2>&1; then detach=setsid; fi
nohup $detach sh -c '${worker.replace(/'/g, `'\\''`)}' </dev/null >/dev/null 2>&1 7>&- 9>&- &
printf 'OK\\n'
`;
}

/** The controller restarts when Dropbear did not come back after the reload. */
export function hostKeyRebootScript(root = ''): string {
  return `set -eu
nohup sh -c 'sleep 2; sync; ${root}/sbin/reboot' </dev/null >/dev/null 2>&1 7>&- 9>&- &
printf 'OK\\n'
`;
}

export type ControllerHostKey = { type: DropbearHostKeyType; line: string };

/** Parses a list or regeneration script's output; anything unexpected is a failure, never echoed. */
export function parseHostKeyList(output: string): ControllerHostKey[] {
  const lines = output.split('\n');
  const end = lines.lastIndexOf('END');
  if (end < 0 || lines.slice(end + 1).some(Boolean)) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
  const keys = lines.slice(0, end).map((line) => {
    const match = KEY_LINE.exec(line);
    if (!match) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
    return { type: match[1] as DropbearHostKeyType, line: match[2] };
  });
  if (new Set(keys.map((key) => key.type)).size !== keys.length) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
  return keys;
}

export interface HostKeyReplacementPorts {
  /** Runs a script as root over the session pinned to the current key. */
  runRoot(script: string, limits: { timeoutMs: number; maxOutputBytes: number }): Promise<string>;
  /** Fingerprints `<algorithm> <base64>` key lines, in order. */
  fingerprint(lines: string[]): Promise<KeyLine[]>;
  /** The keys the controller serves now; none while it is unreachable. */
  scan(): Promise<KeyLine[]>;
  sleep(ms: number): Promise<void>;
  /** Called once, before the controller is changed. */
  starting(): Promise<void>;
  /**
   * Called with the new key to pin as soon as its file is written, before Dropbear serves it: a retry after a failed
   * restart then reaches the controller with the key it will serve, not the placeholder.
   */
  created(key: ScannedHostKey): Promise<void>;
  now(): number;
}

/** How long Dropbear may take to serve the new key before the controller is restarted, and the restart itself. */
export const RELOAD_WAIT_MS = 90_000;
export const REBOOT_WAIT_MS = 5 * 60_000;
const POLL_MS = 5_000;

/**
 * Makes a controller pinned to a WAGO placeholder key serve keys it created itself, and returns the new key to pin.
 * Returns null for a genuine pin: nothing to do. Every placeholder key file is replaced, not only the pinned one.
 */
export async function replacePlaceholderHostKeys(
  pinned: string,
  ports: HostKeyReplacementPorts,
): Promise<ScannedHostKey | null> {
  if (!isPlaceholderHostKey(pinned)) return null;
  const files = await fingerprinted(
    ports,
    await ports.runRoot(hostKeyListScript(), { timeoutMs: 60_000, maxOutputBytes: 8192 }),
  );
  const stale = files.filter((file) => isPlaceholderHostKey(file.key.fingerprint)).map((file) => file.type);
  await ports.starting();

  let current = files;
  if (stale.length)
    current = await fingerprinted(
      ports,
      // RSA key generation takes a while on the CC100.
      await ports.runRoot(hostKeyRegenerationScript(stale), { timeoutMs: 5 * 60_000, maxOutputBytes: 8192 }),
    );
  const keys = current.map((file) => file.key);
  if (keys.some((key) => isPlaceholderHostKey(key.fingerprint))) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
  const target = preferredKey(keys);
  if (!target) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
  await ports.created(target);

  // The new key is pinned already, so a failed request must not end here: the controller would keep serving the
  // placeholder and every retry would fail on the pin. Waiting, then restarting the controller, settles it either way.
  await ports.runRoot(hostKeyReloadScript(), { timeoutMs: 60_000, maxOutputBytes: 1024 }).catch(() => undefined);
  if (await servesOnly(target.fingerprint, keys, ports, RELOAD_WAIT_MS)) return target;
  // Dropbear did not pick up the new keys. The old daemon still serves the pinned key, so ask for a restart over it.
  await ports.runRoot(hostKeyRebootScript(), { timeoutMs: 30_000, maxOutputBytes: 1024 }).catch(() => undefined);
  if (await servesOnly(target.fingerprint, keys, ports, REBOOT_WAIT_MS)) return target;
  throw new Error(HOST_KEY_REPLACEMENT_FAILED);
}

async function fingerprinted(ports: HostKeyReplacementPorts, output: string) {
  const files = parseHostKeyList(output);
  const keys = await ports.fingerprint(files.map((file) => file.line));
  if (keys.length !== files.length) throw new Error(HOST_KEY_REPLACEMENT_FAILED);
  return files.map((file, index) => ({ type: file.type, key: keys[index] }));
}

/**
 * Waits until the controller serves the target key and no placeholder. A served key that is neither a placeholder nor
 * one the controller just created means another device answers: refused, never pinned.
 */
async function servesOnly(
  target: string,
  created: KeyLine[],
  ports: HostKeyReplacementPorts,
  timeoutMs: number,
): Promise<boolean> {
  const known = new Set(created.map((key) => key.fingerprint));
  const deadline = ports.now() + timeoutMs;
  while (ports.now() < deadline) {
    await ports.sleep(POLL_MS);
    const served = await ports.scan();
    if (served.some((key) => !known.has(key.fingerprint) && !isPlaceholderHostKey(key.fingerprint)))
      throw new Error(HOST_KEY_REPLACEMENT_MISMATCH);
    if (
      served.some((key) => key.fingerprint === target) &&
      !served.some((key) => isPlaceholderHostKey(key.fingerprint))
    )
      return true;
  }
  return false;
}
