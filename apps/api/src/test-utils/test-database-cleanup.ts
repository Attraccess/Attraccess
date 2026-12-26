import { randomBytes } from 'node:crypto';
import type { Client } from 'pg';
import {
  applicationName,
  CLEANUP_LOCK,
  connectAdmin,
  databaseComment,
  parseRecord,
  quoteIdent,
  TEMPLATE,
  TEMPLATE_BUILD_LOCK,
  TEMPLATE_CLONE_LOCK,
  TEST_DATABASE,
  testAdminUrl,
  writeRecord,
} from './test-database-server';

const HOUR = 3_600_000;
/** An orphaned test database (or a template that was never finished) is removed after this time. */
export const TEST_DATABASE_MAX_AGE = 24 * HOUR;
/** A template is removed after this time without use. */
export const TEMPLATE_MAX_IDLE = 7 * 24 * HOUR;

const warnToStderr = (message: string) => void process.stderr.write(`${message}\n`);
const codeOf = (error: unknown) => (error as { code?: string }).code;
/** A refused connection to `localhost` (two addresses) has a code, but an empty message. */
const messageOf = (error: unknown) => (error as { message?: string }).message || codeOf(error) || String(error);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function listDatabases(client: Client): Promise<Array<{ name: string; comment: string | null }>> {
  const { rows } = await client.query(
    `SELECT datname AS name, shobj_description(oid, 'pg_database') AS comment FROM pg_database
      WHERE datname LIKE 'att!_%' ESCAPE '!' ORDER BY datname`,
  );
  return rows;
}

async function hasConnections(client: Client, name: string): Promise<boolean> {
  const { rowCount } = await client.query('SELECT 1 FROM pg_stat_activity WHERE datname = $1 LIMIT 1', [name]);
  return Boolean(rowCount);
}

const tryLock = async (client: Client, lock: number): Promise<boolean> =>
  (await client.query('SELECT pg_try_advisory_lock($1) AS locked', [lock])).rows[0].locked;

/** Runs `work` while no run builds or clones a template. Queues behind them, up to the lock timeout. */
async function whileNoTemplateWork<T>(client: Client, work: () => Promise<T>): Promise<T> {
  const held: number[] = [];
  try {
    for (const lock of [TEMPLATE_BUILD_LOCK, TEMPLATE_CLONE_LOCK]) {
      await client.query('SELECT pg_advisory_lock($1)', [lock]);
      held.push(lock);
    }
    return await work();
  } finally {
    for (const lock of held) await client.query('SELECT pg_advisory_unlock($1)', [lock]);
  }
}

function isExpired(name: string, comment: string | null | undefined, now: number): boolean {
  const record = parseRecord(comment ?? null);
  const maxAge = TEMPLATE.test(name) && !name.endsWith('_building') ? TEMPLATE_MAX_IDLE : TEST_DATABASE_MAX_AGE;
  return record !== undefined && now - record.at > maxAge;
}

/**
 * Takes an expired template away from the runs that could use it, by giving it the name of a test database: dropping it
 * waits for a checkpoint, and every run on the server would wait with it for the template locks.
 */
async function retireTemplate(client: Client, name: string, now: number): Promise<string | undefined> {
  const retired = `att_t_${randomBytes(6).toString('hex')}`;
  return whileNoTemplateWork(client, async () => {
    // Read again: a run may have used the template since the list was made.
    if (!isExpired(name, await databaseComment(client, name), now)) return undefined;
    await client.query(`ALTER DATABASE ${quoteIdent(name)} RENAME TO ${quoteIdent(retired)}`);
    return retired;
  });
}

/** Drops an expired database if nobody is connected. Without FORCE: a late connection wins. */
async function dropIfUnused(client: Client, name: string, now: number): Promise<boolean> {
  if (await hasConnections(client, name)) return false;
  const target = TEMPLATE.test(name) ? await retireTemplate(client, name, now) : name;
  if (!target) return false;
  await client.query(`DROP DATABASE ${quoteIdent(target)}`);
  return true;
}

export interface StaleCleanupOptions {
  adminUrl?: string;
  /** Databases to leave alone, such as the template of this checkout. */
  keep?: readonly string[];
  /** Narrows the candidates further (tests of the cleanup); it never widens the allow-list. */
  only?: (name: string) => boolean;
  /** The time that ages are measured against (tests of the cleanup). */
  now?: () => number;
  maxDrops?: number;
  maxMs?: number;
  warn?: (message: string) => void;
}

/**
 * Removes orphaned test databases and unused templates. A database without a comment gets a time record first and ages
 * from then; one with a comment of somebody else is left alone. The work is bounded, so a large backlog shrinks over
 * several runs. Never throws, and prints at most one line.
 *
 * @returns the removed names, or `null` when another cleanup is running.
 */
export async function removeStaleTestDatabases(options: StaleCleanupOptions = {}): Promise<string[] | null> {
  const {
    adminUrl = testAdminUrl(),
    keep = [],
    only = () => true,
    now = Date.now,
    maxDrops = 50,
    maxMs = 10_000,
    warn = warnToStderr,
  } = options;
  const deadline = Date.now() + maxMs;
  const removed: string[] = [];
  const failures: string[] = [];
  let client: Client | undefined;
  try {
    client = await connectAdmin(adminUrl);
    if (!(await tryLock(client, CLEANUP_LOCK))) return null;
    await client.query(`SET lock_timeout = '2s'`);
    for (const { name, comment } of await listDatabases(client)) {
      if (removed.length >= maxDrops || Date.now() >= deadline) break;
      if (!(TEST_DATABASE.test(name) || TEMPLATE.test(name)) || keep.includes(name) || !only(name)) continue;
      try {
        if (comment === null) await writeRecord(client, name, { at: now() });
        else if (isExpired(name, comment, now()) && (await dropIfUnused(client, name, now()))) removed.push(name);
      } catch (error) {
        // 55P03, the lock timeout: in use right now, so a later cleanup looks at it again.
        if (codeOf(error) !== '55P03') failures.push(`${name}: ${messageOf(error)}`);
      }
    }
    const report = [
      ...(removed.length ? [`removed ${removed.length} left by earlier test runs`] : []),
      ...(failures.length ? [`could not clean up ${failures.length} (${failures[0]})`] : []),
    ];
    if (report.length) warn(`Test databases on ${client.host}:${client.port}: ${report.join('; ')}.`);
  } catch (error) {
    warn(`Test database cleanup skipped: ${messageOf(error)}`);
  } finally {
    // Closing the connection releases the cleanup lock.
    await client?.end().catch(() => undefined);
  }
  return removed;
}

export interface RunCleanupOptions {
  run: string;
  adminUrl?: string;
  /** How long to wait for databases the run is still creating. */
  waitMs?: number;
  warn?: (message: string) => void;
}

/** Waits until no helper of the run is at work, so that a creation that outlived its test is finished. */
async function waitForHelpers(client: Client, run: string, waitMs: number): Promise<void> {
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    const { rowCount } = await client.query(
      'SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND pid <> pg_backend_pid() LIMIT 1',
      [applicationName(run)],
    );
    if (!rowCount) return;
    await sleep(100);
  }
}

/**
 * Runs `work`, which cuts connections. Without workers (`--runInBand`, or a single spec) a client that a spec left open
 * lives in this very process, and its unhandled 'error' event would end Jest and fail a green run.
 */
async function survivingCutConnections(work: () => Promise<void>): Promise<void> {
  const ignoreCut = (error: unknown) => {
    // Node wraps the errors of Jest's sandbox, which are not instances of its own Error.
    const cause = (error as { context?: unknown }).context ?? error;
    if (codeOf(cause) !== '57P01' && messageOf(cause) !== 'Connection terminated unexpectedly') throw error;
  };
  process.on('uncaughtException', ignoreCut);
  try {
    await work();
    // The events of the last drop are still on their way.
    await sleep(100);
  } finally {
    process.off('uncaughtException', ignoreCut);
  }
}

/**
 * Removes what one Jest run created and left behind, and names the databases of each spec. Databases of other runs are
 * not candidates. Never throws, and stays quiet when the server cannot be reached (the run may need none).
 */
export async function removeRunDatabases(options: RunCleanupOptions): Promise<void> {
  const { run, adminUrl = testAdminUrl(), waitMs = 30_000, warn = warnToStderr } = options;
  let client: Client | undefined;
  try {
    client = await connectAdmin(adminUrl);
    const admin = client;
    await waitForHelpers(admin, run, waitMs);
    const left = (await listDatabases(admin)).filter(
      ({ name }) => TEST_DATABASE.test(name) && name.includes(`_${run}_`),
    );
    if (!left.length) return;
    const removed = new Map<string, string[]>();
    await survivingCutConnections(async () => {
      for (const { name, comment } of left) {
        try {
          await admin.query(`DROP DATABASE ${quoteIdent(name)} WITH (FORCE)`);
          const spec = parseRecord(comment)?.spec ?? 'An unknown spec';
          removed.set(spec, [...(removed.get(spec) ?? []), name]);
        } catch (error) {
          warn(`Test database ${name} was left behind and could not be removed: ${messageOf(error)}`);
        }
      }
    });
    for (const [spec, names] of removed) {
      warn(`${spec} left ${names.length} test database(s) behind; removed: ${names.join(', ')}`);
    }
  } catch (error) {
    if (client) warn(`Test database cleanup skipped: ${messageOf(error)}`);
  } finally {
    await client?.end().catch(() => undefined);
  }
}
