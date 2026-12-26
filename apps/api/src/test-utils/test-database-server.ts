import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { Client, DatabaseError } from 'pg';

/**
 * What the test helpers and the cleanup of leftover test databases share: the server, the names, the locks and the
 * time record. Jest's global setup loads it, so it must not import anything of the application.
 */
const DEFAULT_ADMIN_URL = 'postgres://attraccess:attraccess@127.0.0.1:5432/postgres';

export function testAdminUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.TEST_DATABASE_URL || env.DATABASE_URL || DEFAULT_ADMIN_URL;
}

/** The URL of another database on the same server as `baseUrl`. */
export function databaseUrl(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

export const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Advisory locks: building a template, cloning one, and cleaning up. */
export const TEMPLATE_BUILD_LOCK = 584001;
export const TEMPLATE_CLONE_LOCK = 584002;
export const CLEANUP_LOCK = 584003;

/** Set by Jest's global setup; part of every database name of the run. */
export const RUN_VARIABLE = 'ATT_TEST_RUN';

/**
 * The only names the cleanup ever removes. A new kind of test database belongs in this list; everything else, such as
 * the `attraccess*` databases of checkouts and lab runs, is never touched.
 */
export const TEST_DATABASE =
  /^att_(?:t|plugin_storage(?:_template)?|step_guard|real_api|packed_plugins|wago_legacy)(?:_[0-9a-f]+)+$/;
export const TEMPLATE = /^att_tpl_[0-9a-f]+(?:_building)?$/;

/** `att_<kind>_<run>_<random>`: the run is in the name, so it is known from the moment the database exists. */
export function testDatabaseName(kind: string, bytes = 4): string {
  const run = process.env[RUN_VARIABLE];
  const name = `att_${kind}_${run ? `${run}_` : ''}${randomBytes(bytes).toString('hex')}`;
  if (!TEST_DATABASE.test(name)) throw new Error(`${name} would never be cleaned up: add its kind to TEST_DATABASE`);
  return name;
}

export const applicationName = (run = process.env[RUN_VARIABLE]) => `att-test-${run ?? 'unknown'}`;

async function connect(url: string): Promise<Client> {
  const client = new Client({
    connectionString: url,
    application_name: applicationName(),
    connectionTimeoutMillis: 10_000,
  });
  // A lost connection also rejects the next query; unhandled, this event would end the whole Jest run.
  client.on('error', () => undefined);
  await client.connect();
  return client;
}

/**
 * A connection for administrative work. Advisory locks only count within one database, so it goes to `postgres`,
 * where checkouts with different admin URLs meet, and to the given database only when the server refuses that one.
 */
export async function connectAdmin(adminUrl = testAdminUrl()): Promise<Client> {
  try {
    return await connect(databaseUrl(adminUrl, 'postgres'));
  } catch (error) {
    if (!(error instanceof DatabaseError)) throw error;
    return connect(adminUrl);
  }
}

export async function withAdmin<T>(work: (client: Client) => Promise<T>): Promise<T> {
  const client = await connectAdmin();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** When a test database was created, or a template last used, kept as the comment of the database. */
export interface DatabaseRecord {
  at: number;
  /** The spec file that created the database, relative to the repository. */
  spec?: string;
}

const RECORD_PREFIX = 'att-test:';

export function parseRecord(comment: string | null): DatabaseRecord | undefined {
  if (!comment?.startsWith(RECORD_PREFIX)) return undefined;
  try {
    const record = JSON.parse(comment.slice(RECORD_PREFIX.length)) as DatabaseRecord;
    return Number.isFinite(record.at) ? record : undefined;
  } catch {
    return undefined;
  }
}

/** The comment of a database, or `undefined` when there is no such database. */
export async function databaseComment(client: Client, name: string): Promise<string | null | undefined> {
  const { rows } = await client.query(
    `SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = $1`,
    [name],
  );
  return rows[0]?.comment;
}

export async function writeRecord(client: Client, name: string, record: DatabaseRecord): Promise<void> {
  const comment = client.escapeLiteral(`${RECORD_PREFIX}${JSON.stringify(record)}`);
  await client.query(`COMMENT ON DATABASE ${quoteIdent(name)} IS ${comment}`);
}

const REPOSITORY = join(__dirname, '..', '..', '..', '..');

/** Records that the database was created or used now. A server that refuses the comment does not fail the test. */
export async function recordUse(client: Client, name: string): Promise<void> {
  const path = (globalThis as { expect?: { getState?: () => { testPath?: string } } }).expect?.getState?.().testPath;
  const spec = path && relative(REPOSITORY, path);
  await writeRecord(client, name, { at: Date.now(), spec }).catch(() => undefined);
}

function feed(directory: string, hash: ReturnType<typeof createHash>): void {
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) feed(path, hash);
    else hash.update(entry).update(readFileSync(path));
  }
}

/** The template of this checkout's migration track. */
export function currentTemplateName(): string {
  const hash = createHash('sha1');
  feed(join(__dirname, '..', 'database', 'postgres', 'migrations'), hash);
  return `att_tpl_${hash.digest('hex').slice(0, 12)}`;
}
