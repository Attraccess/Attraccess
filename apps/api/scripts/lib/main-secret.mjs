// The main secret of an installation: 32 random bytes the server creates on its first start. Every key the server
// needs (stored credentials, token hashes, cookies) is derived from it. Shared by the API, the operator scripts and the
// balena setup, so there is one place that knows the file, the labels and the token format.
//
// Plain Node only and no dependencies: the production image ships this folder beside the scripts, without TypeScript.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  chmodSync,
  chownSync,
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const DOCS_URL = 'https://docs.attraccess.com/#/en/installation/updating?id=fewer-environment-variables';

export const MAIN_SECRET_FILE = 'main-secret';
/** Secrets the data was written with before: JSON array of { kind, secret }, newest first. Older backups need them. */
export const PREVIOUS_SECRETS_FILE = 'previous-secrets.json';

const MAIN_SECRET_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** MAIN_SECRET_DIR, or `secrets` below STORAGE_ROOT (default ./storage, like the API). */
export function mainSecretDirectory(env = process.env, cwd = process.cwd()) {
  const configured = env.MAIN_SECRET_DIR?.trim();
  if (configured) return resolve(cwd, configured);
  return join(resolve(cwd, env.STORAGE_ROOT || 'storage'), 'secrets');
}

export function createMainSecret() {
  return randomBytes(32).toString('base64url');
}

/** A file of the main secret that cannot be used. The message names files and folders, never a value. */
export class MainSecretError extends Error {}

/** The stored main secret, or null when there is none. Throws for a damaged file: it must never be replaced silently. */
export function readMainSecret(directory) {
  let content;
  try {
    content = readFileSync(join(directory, MAIN_SECRET_FILE), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new MainSecretError(
      `The main secret in ${directory} cannot be read (${error.code ?? 'unknown error'}). More: ${DOCS_URL}`,
      {
        cause: error,
      },
    );
  }
  if (!MAIN_SECRET_FORMAT.test(content)) {
    throw new MainSecretError(
      `The main secret file in ${directory} is damaged. Restore it from a backup; do not delete it while the database holds data. More: ${DOCS_URL}`,
    );
  }
  return content;
}

function syncDirectory(directory) {
  let handle;
  try {
    handle = openSync(directory, 'r');
    fsyncSync(handle);
  } catch {
    // Some file systems cannot sync a folder. The file itself is synced.
  } finally {
    if (handle !== undefined) closeSync(handle);
  }
}

/** An operator command in a container runs as root, the server does not: files keep the owner of their folder. */
function ownLike(path, model) {
  if (process.getuid?.() !== 0) return;
  const { uid, gid } = statSync(model);
  chownSync(path, uid, gid);
}

function ensureDirectory(directory) {
  if (!existsSync(directory)) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    ownLike(directory, dirname(directory));
  }
  if ((statSync(directory).mode & 0o777) === 0o700) return;
  try {
    chmodSync(directory, 0o700);
  } catch {
    // A folder of another user (a new volume, a network share). Its files are owner-only whatever its mode is.
  }
}

/** Writes a complete, synced, owner-only file next to its target and returns its path. */
function writeTemporary(directory, name, content) {
  const path = join(directory, `.${name}.${randomBytes(6).toString('hex')}`);
  let handle;
  try {
    handle = openSync(path, 'wx', 0o600);
  } catch (error) {
    throw new MainSecretError(
      `The main secret cannot be stored in ${directory} (${error.code ?? 'unknown error'}). The folder must be ` +
        `writable for the user Attraccess runs as (${process.getuid?.() ?? 'unknown'}).`,
      { cause: error },
    );
  }
  try {
    writeSync(handle, content);
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }
  ownLike(path, directory);
  return path;
}

/** Replaces a file in one step: after a power loss either the old or the new content is there. */
export function writeSecretFile(directory, name, content) {
  ensureDirectory(directory);
  renameSync(writeTemporary(directory, name, content), join(directory, name));
  syncDirectory(directory);
}

/**
 * The stored main secret; creates one when there is none. Several processes may call it at once: `link` fails when the
 * file exists, so one of them wins and all return its secret.
 */
export function ensureMainSecret(directory, secret = createMainSecret()) {
  const existing = readMainSecret(directory);
  if (existing) return existing;
  ensureDirectory(directory);
  const temporary = writeTemporary(directory, MAIN_SECRET_FILE, `${secret}\n`);
  const target = join(directory, MAIN_SECRET_FILE);
  try {
    linkSync(temporary, target);
  } catch (error) {
    // SMB and some NFS shares have no hard links. The caller holds the database lock, so a rename is safe there.
    if (error.code !== 'EEXIST' && !existsSync(target)) renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  syncDirectory(directory);
  return readMainSecret(directory);
}

/** Replaces the main secret on purpose. The old one must be remembered first ({@link rememberPreviousSecret}). */
export function replaceMainSecret(directory, secret) {
  if (!MAIN_SECRET_FORMAT.test(secret)) throw new Error('Not a main secret.');
  writeSecretFile(directory, MAIN_SECRET_FILE, `${secret}\n`);
}

/** @returns {{ kind: 'session-secret' | 'main'; secret: string }[]} */
export function readPreviousSecrets(directory) {
  try {
    const entries = JSON.parse(readFileSync(join(directory, PREVIOUS_SECRETS_FILE), 'utf8'));
    return Array.isArray(entries) ? entries.filter((entry) => entry?.kind && entry?.secret) : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new MainSecretError(
      `${PREVIOUS_SECRETS_FILE} in ${directory} cannot be read. It has to be valid JSON (a " or \\ inside a secret is ` +
        'written as \\" or \\\\), and the user Attraccess runs as has to be allowed to read it.',
      { cause: error },
    );
  }
}

/** Keeps a replaced secret, so a backup from before the change can still be restored. */
export function rememberPreviousSecret(directory, entry) {
  const known = readPreviousSecrets(directory);
  if (known.some(({ kind, secret }) => kind === entry.kind && secret === entry.secret)) return;
  writeSecretFile(
    directory,
    PREVIOUS_SECRETS_FILE,
    `${JSON.stringify([{ kind: entry.kind, secret: entry.secret }, ...known], null, 2)}\n`,
  );
}

// --- Derivation ------------------------------------------------------------------------------------------------------

const SALT = Buffer.from('attraccess/main-secret', 'utf8');

/**
 * One key per purpose (HKDF-SHA256). The labels are fixed: changing one makes the data behind it unreadable. A new
 * scheme gets a new version in its label.
 */
export const LABELS = {
  encryption: 'attraccess/v1/encryption',
  pluginEncryption: (pluginId) => `attraccess/v1/plugin-encryption/${pluginId}`,
  tokenHash: (context) => `attraccess/v1/token-hash/${context}`,
  cookies: 'attraccess/v1/cookies',
  keyCheck: 'attraccess/v1/key-check',
};

export function deriveKey(mainSecret, label, length = 32) {
  if (typeof mainSecret !== 'string' || mainSecret.trim() === '') throw new Error('The main secret is missing');
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(mainSecret.trim(), 'utf8'), SALT, Buffer.from(label, 'utf8'), length),
  );
}

/** Stored in the database: it tells which main secret the data belongs to and reveals nothing about the secret. */
export function keyCheckOf(mainSecret) {
  return deriveKey(mainSecret, LABELS.keyCheck).toString('base64url');
}

export function matchesKeyCheck(mainSecret, stored) {
  const expected = Buffer.from(keyCheckOf(mainSecret));
  const actual = Buffer.from(String(stored));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** The encryption keys below a main secret. */
export function mainKeyring(mainSecret) {
  return {
    content: deriveKey(mainSecret, LABELS.encryption),
    plugin: (pluginId) => deriveKey(mainSecret, LABELS.pluginEncryption(pluginId)),
  };
}

/** The encryption keys earlier releases derived from AUTH_SESSION_SECRET. Only the conversion reads with them. */
export function sessionSecretKeyring(secret) {
  const derive = (info) =>
    Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(secret.trim(), 'utf8'),
        Buffer.from('attraccess.encryption.salt', 'utf8'),
        Buffer.from(info, 'utf8'),
        32,
      ),
    );
  return {
    content: derive('attraccess|aes-256-gcm|content-encryption'),
    plugin: (pluginId) => derive(`attraccess|aes-256-gcm|plugin-secret|${pluginId}`),
  };
}

export function keyringOf({ kind, secret }) {
  return kind === 'main' ? mainKeyring(secret) : sessionSecretKeyring(secret);
}

// --- Token format: v1.<base64url(iv | ciphertext | tag)>, AES-256-GCM -------------------------------------------------

export const TOKEN_VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function encryptToken(key, plaintext) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return `${TOKEN_VERSION}.${Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url')}`;
}

/** Throws for a malformed token and for a wrong key: AES-GCM never yields wrong plaintext. */
export function decryptToken(key, token) {
  const [version, encoded] = token.split('.', 2);
  if (version !== TOKEN_VERSION || !encoded) throw new Error('decrypt: unsupported or malformed token');
  const payload = Buffer.from(encoded, 'base64url');
  if (payload.toString('base64url') !== encoded) throw new Error('decrypt: token payload not canonical');
  if (payload.length < IV_BYTES + TAG_BYTES + 1) throw new Error('decrypt: token payload too short');
  const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, IV_BYTES));
  decipher.setAuthTag(payload.subarray(payload.length - TAG_BYTES));
  return Buffer.concat([
    decipher.update(payload.subarray(IV_BYTES, payload.length - TAG_BYTES)),
    decipher.final(),
  ]).toString('utf8');
}
