import type { Client } from 'pg';
import {
  applicationName,
  CLEANUP_LOCK,
  connectAdmin,
  parseRecord,
  quoteIdent,
  TEMPLATE_BUILD_LOCK,
  TEMPLATE_CLONE_LOCK,
  testAdminUrl,
  writeRecord,
} from './test-database-server';

/**
 * Removes test databases that a run left behind. Only names that tests generate qualify; everything else, such as the
 * `attraccess*` databases of checkouts and lab runs, is never touched.
 */
const TEST_DATABASE =
  /^att_(?:t|plugin_storage(?:_template)?|step_guard|real_api|packed_plugins|wago_legacy)(?:_[0-9a-f]+)+$/;
const TEMPLATE = /^att_tpl_[0-9a-f]+(?:_building)?$/;

const HOUR = 3_600_000;
/** An orphaned test database (or a template that was never finished) is removed after this time. */
export const TEST_DATABASE_MAX_AGE = 24 * HOUR;
/** A template is removed after this time without use. */
export const TEMPLATE_MAX_IDLE = 7 * 24 * HOUR;

const warnToStderr = (message: string) => void process.stderr.write(`${message}\n`);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const isTestName = (name: string) => TEST_DATABASE.test(name) || TEMPLATE.test(name);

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

/**
 * Runs `work` while no run builds or clones a template. Queues behind the clones of a busy server, but gives up after
 * the lock timeout (55P03), so a long template build does not hold the cleanup.
 */
async function whileNoTemplateWork(client: Client, work: () => Promise<boolean>): Promise<boolean> {
  const held: number[] = [];
  try {
    for (const lock of [TEMPLATE_BUILD_LOCK, TEMPLATE_CLONE_LOCK]) {
      try {
        await client.query('SELECT pg_advisory_lock($1)', [lock]);
      } catch (error) {
        if ((error as { code?: string }).code === '55P03') return false;
        throw error;
      }
      held.push(lock);
    }
    return await work();
  } finally {
    for (const lock of held) await client.query('SELECT pg_advisory_unlock($1)', [lock]);
  }
}

const maxAge = (name: string) =>
  TEMPLATE.test(name) && !name.endsWith('_building') ? TEMPLATE_MAX_IDLE : TEST_DATABASE_MAX_AGE;

/** Drops `name` if it is still old enough and nobody is connected. Without FORCE: a late connection wins. */
async function dropIfUnused(client: Client, name: string): Promise<boolean> {
  const drop = async () => {
    // Read again: a run may have used the template since the list was made.
    const { rows } = await client.query(
      `SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = $1`,
      [name],
    );
    const record = parseRecord(rows[0]?.comment ?? null);
    if (!record || Date.now() - record.at <= maxAge(name)) return false;
    await client.query(`DROP DATABASE ${quoteIdent(name)}`);
    return true;
  };
  if (await hasConnections(client, name)) return false;
  return TEMPLATE.test(name) ? whileNoTemplateWork(client, drop) : drop();
}

export interface StaleCleanupOptions {
  adminUrl?: string;
  /** Databases to leave alone, such as the template of this checkout. */
  keep?: readonly string[];
  /** Narrows the candidates further (tests of the cleanup); it never widens the allow-list. */
  only?: (name: string) => boolean;
  maxDrops?: number;
  maxMs?: number;
  warn?: (message: string) => void;
}

/**
 * Removes orphaned test databases and unused templates. A database without a time record is recorded first and ages
 * from then. The work is bounded, so a large backlog shrinks over several runs. Never throws.
 *
 * @returns the removed names, or `null` when another cleanup is running.
 */
export async function removeStaleTestDatabases(options: StaleCleanupOptions = {}): Promise<string[] | null> {
  const {
    adminUrl = testAdminUrl(),
    keep = [],
    only = () => true,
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
      if (!isTestName(name) || keep.includes(name) || !only(name)) continue;
      try {
        const record = parseRecord(comment);
        if (!record) await writeRecord(client, name, { at: Date.now() });
        else if (Date.now() - record.at > maxAge(name) && (await dropIfUnused(client, name))) removed.push(name);
      } catch (error) {
        failures.push(`${name}: ${messageOf(error)}`);
      }
    }
    if (removed.length) warn(`Removed ${removed.length} leftover test database(s).`);
    if (failures.length) warn(`Could not clean up ${failures.length} test database(s), first ${failures[0]}`);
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
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/**
 * Removes what one Jest run created and left behind, and names each database with its spec. Databases of other runs
 * are not candidates. Never throws, and stays quiet when the server cannot be reached (the run may need none).
 */
export async function removeRunDatabases(options: RunCleanupOptions): Promise<void> {
  const { run, adminUrl = testAdminUrl(), waitMs = 30_000, warn = warnToStderr } = options;
  let client: Client | undefined;
  try {
    client = await connectAdmin(adminUrl);
    await waitForHelpers(client, run, waitMs);
    for (const { name, comment } of await listDatabases(client)) {
      if (!TEST_DATABASE.test(name) || !name.includes(`_${run}_`)) continue;
      const spec = parseRecord(comment)?.spec;
      try {
        await client.query(`DROP DATABASE ${quoteIdent(name)} WITH (FORCE)`);
        warn(`Test database ${name} was left behind${spec ? ` by ${spec}` : ''}; removed.`);
      } catch (error) {
        warn(`Test database ${name} was left behind and could not be removed: ${messageOf(error)}`);
      }
    }
  } catch (error) {
    if (client) warn(`Test database cleanup skipped: ${messageOf(error)}`);
  } finally {
    await client?.end().catch(() => undefined);
  }
}
