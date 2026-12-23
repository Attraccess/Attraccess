// The database: finds the password that works, keeps a dump before the first change, sets the new password.
import { execFile } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { SetupError, UPDATE_DOCS_URL } from './values.mjs';

const run = promisify(execFile);
export const DUMP_FILE = 'attraccess.dump';

/** The connection without the password (a command line can be read by every process) and the password beside it. */
export function connectionOf(url) {
  const parsed = new URL(url);
  // As text: searchParams would write the other parameters in a form libpq does not read (a space as "+").
  const query = parsed.search.slice(1).split('&');
  const inQuery = query.find((part) => part.startsWith('password='));
  // A password in the query wins, as in libpq.
  const password = decodeURIComponent(inQuery?.slice('password='.length) ?? parsed.password);
  parsed.password = '';
  if (inQuery) parsed.search = query.filter((part) => !part.startsWith('password=')).join('&');
  return { url: parsed.toString(), environment: { ...process.env, PGPASSWORD: password, PGCONNECT_TIMEOUT: '10' } };
}

/** Runs one statement; the statement goes through stdin, never through the command line. Returns the output. */
export async function sql(url, statement) {
  const { url: target, environment } = connectionOf(url);
  const child = run('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-d', target], {
    env: environment,
    maxBuffer: 64 * 1024 * 1024,
  });
  // psql may end before it read the statement; its exit code tells why.
  child.child.stdin.on('error', () => undefined);
  child.child.stdin.end(statement);
  return (await child).stdout.trim();
}

const refusedLogin = (error) =>
  /password authentication failed|no password supplied|role ".*" does not exist/.test(error.stderr ?? '');

/** True or false for a right or wrong password. Waits while the server is not up yet. */
export async function canLogIn(url, { attempts = 150, wait = 2000, log = () => undefined } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      await sql(url, 'SELECT 1');
      return true;
    } catch (error) {
      if (refusedLogin(error)) return false;
      if (attempt >= attempts) {
        throw new SetupError('The database cannot be reached. See the log of the postgres service.');
      }
      if (attempt % 15 === 1) log('waiting for the database');
      await sleep(wait);
    }
  }
}

/** A password as PostgreSQL stores it (SCRAM-SHA-256), so the password itself never reaches a server log. */
export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(password.normalize('NFKC'), salt, iterations, 32, 'sha256');
  const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
  const storedKey = createHash('sha256').update(hmac(salted, 'Client Key')).digest('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${hmac(salted, 'Server Key').toString('base64')}`;
}

export const setPassword = (url, user, password) =>
  sql(url, `ALTER ROLE "${user.replaceAll('"', '""')}" WITH PASSWORD '${scramVerifier(password)}';`);

/** A complete dump of the database as it was before the update, once. The backup service removes it later. */
export async function dumpBeforeUpdate(url, folder) {
  const target = join(folder, DUMP_FILE);
  if (existsSync(target)) return false;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  const partial = `${target}.partial`;
  rmSync(partial, { force: true });
  const { url: source, environment } = connectionOf(url);
  const previous = process.umask(0o077);
  try {
    await run('pg_dump', ['--format=custom', '--no-owner', `--dbname=${source}`, `--file=${partial}`], {
      env: environment,
    });
  } catch (error) {
    rmSync(partial, { force: true });
    throw new SetupError(
      `The database could not be saved before the update (${lastLine(error.stderr)}). Nothing was changed.`,
    );
  } finally {
    process.umask(previous);
  }
  renameSync(partial, target);
  return true;
}

const lastLine = (text) => (text ?? '').trim().split('\n').at(-1) || 'unknown error';

/**
 * Makes the device's own PostgreSQL accept `password`. `candidates` are passwords it may have now. With
 * `fixed` (the operator set the password) nothing is changed: a value that does not work is a mistake.
 * `beforeChange` runs with a working connection before the first change.
 */
export async function applyDatabasePassword({ urlFor, user, password, fixed, candidates, beforeChange, log }) {
  if (await canLogIn(urlFor(password), { log })) {
    await beforeChange(urlFor(password));
    return;
  }
  if (fixed) {
    throw new SetupError(
      'POSTGRES_PASSWORD (or the password in DATABASE_URL) is not the password of the database on this device. ' +
        'Nothing was changed. Delete the variable: the device then uses its own password.',
    );
  }
  for (const candidate of [...new Set(candidates)].filter((value) => value && value !== password)) {
    if (!(await canLogIn(urlFor(candidate), { log }))) continue;
    await beforeChange(urlFor(candidate));
    await setPassword(urlFor(candidate), user, password);
    if (!(await canLogIn(urlFor(password), { log }))) {
      throw new SetupError('The new database password does not work.');
    }
    if (await canLogIn(urlFor(candidate), { log })) throw new SetupError('The earlier database password still works.');
    log('the database has its new password');
    return;
  }
  throw new SetupError(
    'None of the known passwords opens the database on this device. Nothing was changed. Set POSTGRES_PASSWORD to the ' +
      `password the database has now and restart. More: ${UPDATE_DOCS_URL}`,
  );
}
