#!/usr/bin/env node
/* eslint-disable no-console -- CLI output. */
// Server-side recovery of a user's two-factor sign-in (ATT-1471): for the last administrator, or anyone with shell
// access to the server, when no administrator can use the API. It issues a one-time recovery code for the user,
// ends all their sessions and records an audit event. The user redeems the code in the sign-in dialog, which turns
// two-factor sign-in recovery start, so they can set up an authenticator app again.
//
// Usage: node recover-two-factor.mjs --user <username|id> --reason "<text>" [--db <url>]
//   Source checkout: pnpm nx run api:recover-two-factor -- --user alice --reason "Lost phone, verified in person"
//   Docker image:    node /app/dist/apps/api/scripts/recover-two-factor.mjs --user alice --reason "..."
// It reads the main secret of the installation from the same folder as the API (the code is stored as an HMAC under a
// key derived from it). Without --db the database is DATABASE_URL, like the API. With VALKEY_URL set the script also ends sessions kept in Valkey.
//
// Plain Node only: the production image has no TypeScript sources, so nothing here may import a .ts file
// (./lib ships beside it). Dependencies are pg and (optional, dynamic) ioredis, which the
// deployed API package ships.
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchesKeyCheckOfDatabase } from './lib/convert-secrets.mjs';
import {
  describeLocation,
  loadEnvironmentFile,
  postgresProvider,
  resolveDatabaseProvider,
} from './lib/database-provider.mjs';
import { deriveKey, LABELS, mainSecretDirectory, readMainSecret } from './lib/main-secret.mjs';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 10;
export const CODE_VALID_MINUTES = 30;
export const REASON_MIN_LENGTH = 10;
export const REASON_MAX_LENGTH = 500;
const AUDIT_REASON_MAX_JSON_BYTES = 600;
const USER_SESSIONS_PREFIX = 'user_sessions:';

// REVOKE_USER_SCRIPT of apps/api/src/users-and-auth/auth/session-store/valkey-session-scripts.ts (with its common
// part), character for character. A copy, because this folder may not import TypeScript: change both together
// (src/encryption/token-hash.recovery-code.golden.spec.ts compares them).
export const VALKEY_REVOKE_USER_SCRIPT = `
local now = tonumber(ARGV[1])
local function remove(token)
  local key = 'session:' .. token
  local data = redis.call('HGETALL', key)
  if #data == 0 then return 0 end
  local values = {}
  for i=1,#data,2 do values[data[i]]=data[i+1] end
  local expiry = tonumber(values.expiresAtMs or (now + redis.call('PTTL', key)))
  redis.call('DEL', key)
  redis.call('DEL', 'session_lineage:' .. (values.lineageId or token))
  redis.call('SREM', 'user_sessions:' .. values.userId, token)
  local indexes = cjson.decode(values.ssoIndexes or '[]')
  for _,index in ipairs(indexes) do redis.call('ZREM', index, token) end
  return expiry > now and 1 or 0
end
local function index(token, values, expiry)
  redis.call('SET', 'session_lineage:' .. (values.lineageId or token), token, 'PXAT', expiry)
  redis.call('SADD', 'user_sessions:' .. values.userId, token)
  redis.call('EXPIRE', 'user_sessions:' .. values.userId, 604800)
  for _,key in ipairs(cjson.decode(values.ssoIndexes or '[]')) do
    redis.call('ZREMRANGEBYSCORE', key, '-inf', now)
    redis.call('ZADD', key, expiry, token)
    redis.call('EXPIRE', key, 604800)
  end
end

local count = 0
local keep = ARGV[2] or ''
local kept = false
for _,token in ipairs(redis.call('SMEMBERS', KEYS[1])) do
  if keep ~= '' and (redis.call('HGET', 'session:' .. token, 'lineageId') or token) == keep then
    kept = true
  else
    count = count + remove(token)
    redis.call('SREM', KEYS[1], token)
  end
end
if not kept then redis.call('DEL', KEYS[1]) end
return count
`;

/** A refusal the operator can act on: nothing was changed. */
export class RecoveryRefusedError extends Error {}

/** The HMAC key of recovery codes: TokenHashService.getHashKey('recovery'). */
export function recoveryHashKey(secret) {
  return deriveKey(secret, LABELS.tokenHash('recovery'));
}

/** Same input rules as normalizeRecoveryCode of the API: no case, spaces or hyphens; null when it cannot be a code. */
export function normalizeCode(input) {
  const normalized = String(input)
    .replace(/[\s-]+/g, '')
    .toUpperCase();
  if (normalized.length !== CODE_LENGTH) return null;
  for (const char of normalized) if (!CODE_ALPHABET.includes(char)) return null;
  return normalized;
}

/** TokenHashService.hashRecoveryCode of the normalized code: HMAC-SHA256, base64url. */
export function hashRecoveryCode(secret, code) {
  const normalized = normalizeCode(code);
  if (!normalized) throw new TypeError('Not a recovery code');
  return createHmac('sha256', recoveryHashKey(secret)).update(normalized, 'utf8').digest('base64url');
}

/** A fresh code, formatted XXXXX-XXXXX. */
export function generateCode() {
  let raw = '';
  for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** fitAuditText of the API: shortens with a "..." suffix so the JSON form takes at most `maxJsonBytes` bytes. */
export function fitAuditText(text, maxJsonBytes) {
  if (Buffer.byteLength(JSON.stringify(text), 'utf8') <= maxJsonBytes) return text;
  const suffix = '...';
  let result = '';
  for (const character of text) {
    if (Buffer.byteLength(JSON.stringify(result + character + suffix), 'utf8') > maxJsonBytes) break;
    result += character;
  }
  return result + suffix;
}

/** The database URL: DATABASE_URL, resolved like the API does. */
export function resolveDatabaseUrl(env = process.env) {
  return resolveDatabaseProvider(env).defaultLocation(env);
}

export function validateReason(reason) {
  if (typeof reason !== 'string') throw new RecoveryRefusedError('--reason is required');
  const trimmed = reason.trim();
  if (trimmed.length < REASON_MIN_LENGTH || trimmed.length > REASON_MAX_LENGTH) {
    throw new RecoveryRefusedError(`--reason must be ${REASON_MIN_LENGTH} to ${REASON_MAX_LENGTH} characters`);
  }
  // The audit log only stores printable text on one line.
  if ([...trimmed].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)) {
    throw new RecoveryRefusedError('--reason must not contain control characters or line breaks');
  }
  return trimmed;
}

export function parseArgs(argv, env = process.env) {
  let user;
  let reason;
  let db;
  const value = (name, i) => {
    const next = argv[i + 1];
    if (next === undefined) throw new Error(`${name} needs a value`);
    return next;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--user') user = value(arg, i++);
    else if (arg.startsWith('--user=')) user = arg.slice('--user='.length);
    else if (arg === '--reason') reason = value(arg, i++);
    else if (arg.startsWith('--reason=')) reason = arg.slice('--reason='.length);
    else if (arg === '--db') db = value(arg, i++);
    else if (arg.startsWith('--db=')) db = arg.slice('--db='.length);
    else if (arg === '--') continue;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!user?.trim()) throw new Error('--user <username|id> is required');
  return { user: user.trim(), reason: validateReason(reason), databaseUrl: db ?? resolveDatabaseUrl(env) };
}

const MAX_USER_ID = 2_147_483_647;
const describeUser = (user) => `"${user.username}" (id ${user.id})`;

/**
 * The active user the operator means, locked for the transaction. Usernames are unique only case-sensitively, so an
 * exact username wins; without one, a case-insensitive match counts only when it is the only one. All-digit input is
 * an id or a username: when it names two different users, the operator must say which. Refuses ambiguous input.
 */
async function findUser(db, provider, identifier) {
  const select = `SELECT id, username FROM "user" WHERE "deletedAt" IS NULL AND`;
  const asId = /^\d+$/.test(identifier) ? Number(identifier) : null;
  const byId =
    asId !== null && asId <= MAX_USER_ID ? await provider.get(db, `${select} "id" = ? FOR UPDATE`, [asId]) : undefined;
  const byName = await provider.get(db, `${select} "username" = ? FOR UPDATE`, [identifier]);
  if (byId && byName && byId.id !== byName.id) {
    throw new RecoveryRefusedError(
      `"${identifier}" is the id of ${describeUser(byId)} and the username of ${describeUser(byName)}. ` +
        `Use the username "${byId.username}" or the id ${byName.id} instead.`,
    );
  }
  if (byId ?? byName) return byId ?? byName;
  const matches = await provider.all(db, `${select} lower("username") = lower(?) ORDER BY "id" FOR UPDATE`, [
    identifier,
  ]);
  if (matches.length > 1) {
    throw new RecoveryRefusedError(
      `"${identifier}" matches several users when case is ignored: ${matches.map(describeUser).join(', ')}. ` +
        'Use the exact username or the numeric id.',
    );
  }
  return matches[0];
}

/**
 * Issues the recovery code for a user, in one transaction. Throws RecoveryRefusedError (nothing changed) for an
 * unknown, SSO or two-factor-less user. Returns the code (the only place it exists in clear) and its expiry.
 */
export async function recoverTwoFactor(
  db,
  { user, reason, secret, provider = postgresProvider, now = new Date(), code = generateCode() },
) {
  if (!secret) throw new RecoveryRefusedError('The main secret of the installation is required');
  const cleanReason = validateReason(reason);
  const expiresAt = new Date(now.getTime() + CODE_VALID_MINUTES * 60_000);
  const codeHash = hashRecoveryCode(secret, code);
  await provider.begin(db);
  try {
    const target = await findUser(db, provider, String(user).trim());
    if (!target) throw new RecoveryRefusedError(`No active user "${user}" (use the username or the numeric id).`);
    const sso = await provider.get(
      db,
      `SELECT 1 AS found FROM "authentication_detail" WHERE "userId" = ? AND "type" = 'sso' LIMIT 1`,
      [target.id],
    );
    if (sso) {
      throw new RecoveryRefusedError(
        `"${target.username}" signs in through single sign-on; their identity provider handles two-factor, not Attraccess.`,
      );
    }
    const totp = await provider.get(
      db,
      `SELECT 1 AS found FROM "authentication_detail" WHERE "userId" = ? AND "type" = 'totp' AND "totpEnabledAt" IS NOT NULL AND "totpSecret" IS NOT NULL LIMIT 1`,
      [target.id],
    );
    if (!totp) throw new RecoveryRefusedError(`"${target.username}" has no two-factor sign-in turned on.`);

    await provider.run(db, `DELETE FROM "two_factor_admin_code" WHERE "userId" = ?`, [target.id]);
    await provider.run(
      db,
      `INSERT INTO "two_factor_admin_code" ("userId", "codeHash", "issuerId", "issuedAt", "expiresAt", "consumedAt") VALUES (?, ?, NULL, ?, ?, NULL)`,
      [target.id, codeHash, now, expiresAt],
    );
    // Also starts the 7-day block of password reset by email.
    await provider.run(
      db,
      `INSERT INTO "two_factor_user_state" ("userId", "adminCodeIssuedAt") VALUES (?, ?) ON CONFLICT ("userId") DO UPDATE SET "adminCodeIssuedAt" = EXCLUDED."adminCodeIssuedAt"`,
      [target.id, now],
    );
    await provider.run(
      db,
      `UPDATE "user" SET "passwordResetToken" = NULL, "passwordResetTokenExpiresAt" = NULL WHERE "id" = ?`,
      [target.id],
    );
    await provider.run(db, `DELETE FROM "session" WHERE "userId" = ?`, [target.id]);
    await provider.run(
      db,
      `UPDATE "two_factor_recovery_request" SET "status" = 'cancelled' WHERE "userId" = ? AND "status" IN ('pending', 'approved')`,
      [target.id],
    );
    // The row of identityAuditEvent('two_factor_admin_reset', ...) as AuditStorage writes it: no actor, no request.
    const details = JSON.stringify({
      method: 'server_cli',
      recoveryReason: fitAuditText(cleanReason, AUDIT_REASON_MAX_JSON_BYTES),
    });
    await provider.run(
      db,
      `INSERT INTO "audit_log" ("at", "domain", "pluginId", "action", "operationId", "actorId", "authenticationMethod", "apiTokenId", "outcome", "subjectType", "subjectId", "ipAddress", "userAgent", "details") VALUES (?, 'identity', NULL, 'identity.two_factor_admin_reset', ?, NULL, NULL, NULL, 'succeeded', 'identity.user', ?, NULL, NULL, ?)`,
      [now, randomUUID(), target.id, details],
    );
    await provider.commit(db);
    return { userId: target.id, username: target.username, code, expiresAt };
  } catch (error) {
    await provider.rollback(db).catch(() => undefined);
    throw error;
  }
}

/**
 * Ends the user's sessions kept in Valkey. Never throws: returns `{ revoked }` or `{ warning }`.
 * `importer` is injectable for tests.
 */
export async function revokeValkeySessions(
  userId,
  env = process.env,
  importer = () => import('ioredis'),
  now = Date.now(),
) {
  const url = env.VALKEY_URL?.trim();
  if (!url) return { skipped: true };
  let client;
  try {
    const module = await importer();
    const Redis = module.default ?? module.Redis ?? module;
    client = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 5000,
      commandTimeout: 5000,
      retryStrategy: () => null,
    });
    client.on?.('error', () => undefined);
    await client.connect();
    const revoked = Number(await client.eval(VALKEY_REVOKE_USER_SCRIPT, 1, `${USER_SESSIONS_PREFIX}${userId}`, now));
    return { revoked };
  } catch (error) {
    // The message may carry the URL with its password: only the error class is shown.
    return { warning: `${error?.code ?? error?.name ?? 'error'}` };
  } finally {
    client?.disconnect?.();
  }
}

async function main() {
  loadEnvironmentFile();
  const provider = resolveDatabaseProvider(process.env);
  const { user, reason, databaseUrl } = parseArgs(process.argv.slice(2));
  const directory = mainSecretDirectory();
  const secret = readMainSecret(directory);
  if (!secret) {
    throw new RecoveryRefusedError(
      `There is no main secret in ${directory}. Run this where the API runs, with its STORAGE_ROOT.`,
    );
  }
  const { host, database } = describeLocation(databaseUrl);
  const db = await provider.open(databaseUrl);
  let result;
  try {
    if (!(await matchesKeyCheckOfDatabase(db, secret))) {
      throw new RecoveryRefusedError(`The main secret in ${directory} does not belong to this database.`);
    }
    result = await recoverTwoFactor(db, { user, reason, secret, provider });
  } finally {
    await provider.close(db);
  }
  const valkey = await revokeValkeySessions(result.userId);
  console.log(`Two-factor recovery issued for "${result.username}" (id ${result.userId}) in ${database} on ${host}.`);
  console.log(`All sessions of the user in the database were ended.`);
  if (valkey.skipped) {
    console.error(
      'NOTE: VALKEY_URL is not set, so sessions kept in Valkey were not touched. If the API runs with Valkey, they stay valid until the code is redeemed; set VALKEY_URL (the same value as the API) to end them now.',
    );
  }
  if (valkey.revoked !== undefined) console.log(`${valkey.revoked} session(s) in Valkey were ended.`);
  if (valkey.warning) {
    console.error(
      `WARNING: sessions in Valkey could not be ended from this script (${valkey.warning}). They are ended anyway the moment the code is redeemed.`,
    );
  }
  console.log('');
  console.log(`  Recovery code: ${result.code}`);
  console.log(`  Valid for ${CODE_VALID_MINUTES} minutes (until ${result.expiresAt.toISOString()}), one use.`);
  console.log('');
  console.log('Hand this code over in person. It is not sent anywhere.');
  console.log('The user redeems it at sign-in; the API then notifies them by email.');
  console.log('This script has no mail stack, so no notice goes out before then.');
  console.log('Password reset by email is blocked for this user for 7 days.');
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(`recover-two-factor failed: ${error.message}`);
    process.exit(1);
  });
}
