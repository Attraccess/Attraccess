import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import {
  removeRunDatabases,
  removeStaleTestDatabases,
  StaleCleanupOptions,
  TEMPLATE_MAX_IDLE,
  TEST_DATABASE_MAX_AGE,
} from './test-database-cleanup';
import {
  CLEANUP_LOCK,
  connectAdmin,
  databaseUrl,
  parseRecord,
  quoteIdent,
  TEMPLATE_CLONE_LOCK,
  testAdminUrl,
  testDatabaseName,
  writeRecord,
} from './test-database-server';

jest.setTimeout(120_000);

/**
 * Every database here carries this token, and every cleanup is narrowed to it (`only`), so the spec never removes
 * anything else from the server, however old the timestamps it writes.
 */
const token = randomBytes(6).toString('hex');
const HOUR = 3_600_000;

describe('cleanup of leftover test databases', () => {
  let admin: Client;
  const created: string[] = [];

  beforeAll(async () => {
    admin = await connectAdmin();
  });

  afterAll(async () => {
    for (const name of created) await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
    await admin.end();
  });

  const create = async (name: string, ageMs?: number): Promise<string> => {
    await admin.query(`CREATE DATABASE ${quoteIdent(name)}`);
    created.push(name);
    if (ageMs !== undefined) await writeRecord(admin, name, { at: Date.now() - ageMs, spec: 'some.spec.ts' });
    return name;
  };
  const existing = async (names: string[]): Promise<string[]> => {
    const { rows } = await admin.query('SELECT datname FROM pg_database WHERE datname = ANY($1)', [names]);
    return names.filter((name) => rows.some((row) => row.datname === name));
  };
  const recordOf = async (name: string) =>
    parseRecord(
      (
        await admin.query(
          `SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = $1`,
          [name],
        )
      ).rows[0].comment,
    );
  /** The global setup of a run beside this one may hold the cleanup lock for a moment. */
  const cleanUp = async (options: StaleCleanupOptions = {}): Promise<string[]> => {
    for (;;) {
      // A loaded server drops slowly: the bound per run must not cut these tests short.
      const only = (name: string) => name.includes(token);
      const removed = await removeStaleTestDatabases({ only, maxMs: 90_000, ...options });
      if (removed) return removed;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  const suffix = () => `${token}_${randomBytes(3).toString('hex')}`;
  const templateName = () => `att_tpl_${token}${randomBytes(3).toString('hex')}`;

  it('removes orphans of every test name after a day, and templates after a week without use', async () => {
    const stale = [
      await create(`att_t_1_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_plugin_storage_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_plugin_storage_template_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_step_guard_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_real_api_1_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_packed_plugins_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_wago_legacy_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`${templateName()}_building`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(templateName(), TEMPLATE_MAX_IDLE + HOUR),
    ];
    const current = await create(templateName(), TEMPLATE_MAX_IDLE + HOUR);
    const fresh = [
      await create(`att_t_1_${suffix()}`, TEST_DATABASE_MAX_AGE - HOUR),
      await create(templateName(), TEMPLATE_MAX_IDLE - HOUR),
      current,
    ];

    // Templates wait for runs that are cloning; on a busy server one may need a later cleanup, as in real use.
    for (let pass = 0; pass < 20 && (await existing(stale)).length; pass++) await cleanUp({ keep: [current] });

    expect(await existing([...stale, ...fresh])).toEqual(fresh);
  });

  it('records a database without a time record first and counts its age from there', async () => {
    const unrecorded = await create(`att_t_1_${suffix()}`);
    const template = await create(templateName());

    await cleanUp();

    expect(await existing([unrecorded, template])).toEqual([unrecorded, template]);
    for (const name of [unrecorded, template]) expect((await recordOf(name))?.at).toBeGreaterThan(Date.now() - HOUR);
  });

  it('never removes a name outside the allow-list', async () => {
    const names = [`attraccess_x_${token}`, `attraccess_hil_${token}`, `attxt_1_${token}`, `att_other_${token}`];
    for (const name of names) await create(name, 30 * TEST_DATABASE_MAX_AGE);

    await cleanUp({ only: (name) => name.includes(token) || name === 'postgres' });

    expect(await existing([...names, 'postgres'])).toEqual([...names, 'postgres']);
  });

  it('leaves a database with an open connection, however old', async () => {
    const name = await create(`att_t_1_${suffix()}`, 30 * TEST_DATABASE_MAX_AGE);
    const connection = new Client({ connectionString: databaseUrl(testAdminUrl(), name) });
    await connection.connect();
    try {
      await cleanUp();
      expect(await existing([name])).toEqual([name]);
    } finally {
      await connection.end();
    }
  });

  it('leaves templates alone while a run clones one', async () => {
    const name = await create(templateName(), TEMPLATE_MAX_IDLE + HOUR);
    const clone = await connectAdmin();
    try {
      await clone.query('SELECT pg_advisory_lock($1)', [TEMPLATE_CLONE_LOCK]);
      await cleanUp();
      expect(await existing([name])).toEqual([name]);
    } finally {
      await clone.end();
    }
  });

  it('skips when another cleanup is running', async () => {
    const other = await connectAdmin();
    try {
      await other.query('SELECT pg_advisory_lock($1)', [CLEANUP_LOCK]);
      expect(await removeStaleTestDatabases({ only: () => false })).toBeNull();
    } finally {
      await other.end();
    }
  });

  it('does a bounded amount of work per run', async () => {
    const stale = [
      await create(`att_t_1_${token}_b0`, TEST_DATABASE_MAX_AGE + HOUR),
      await create(`att_t_1_${token}_b1`, TEST_DATABASE_MAX_AGE + HOUR),
    ];
    const only = (name: string) => stale.includes(name);

    await cleanUp({ only, maxDrops: 1 });
    expect(await existing(stale)).toHaveLength(1);
    await cleanUp({ only, maxMs: 0 });
    expect(await existing(stale)).toHaveLength(1);
  });

  it('warns once and does not fail when the role may not drop, or no server answers', async () => {
    const name = await create(`att_t_1_${suffix()}`, TEST_DATABASE_MAX_AGE + HOUR);
    const role = `att_cleanup_role_${token}`;
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD 'restricted'`);
    const restricted = new URL(testAdminUrl());
    restricted.username = role;
    restricted.password = 'restricted';
    const warn = jest.fn();
    try {
      await cleanUp({ adminUrl: restricted.toString(), only: (candidate) => candidate === name, warn });
      expect(await existing([name])).toEqual([name]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(name));
    } finally {
      await admin.query(`DROP ROLE ${role}`);
    }

    warn.mockClear();
    const nowhere = 'postgres://nobody:nothing@127.0.0.1:1/postgres';
    await expect(removeStaleTestDatabases({ adminUrl: nowhere, warn })).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockClear();
    await removeRunDatabases({ run: token, adminUrl: nowhere, warn });
    expect(warn).not.toHaveBeenCalled();
  });

  it('removes at the end of a run exactly what that run left, and names the spec', async () => {
    const run = randomBytes(4).toString('hex');
    const left = await create(`att_t_1_${run}_${token}`, 0);
    const connection = new Client({ connectionString: databaseUrl(testAdminUrl(), left) });
    connection.on('error', () => undefined);
    await connection.connect();
    const others = [
      await create(`att_t_1_${randomBytes(4).toString('hex')}_${token}`, 0),
      await create(`attraccess_${run}_${token}`, 0),
    ];
    const warn = jest.fn();

    await removeRunDatabases({ run, warn });
    await connection.end().catch(() => undefined);

    expect(await existing([left, ...others])).toEqual(others);
    expect(warn.mock.calls).toEqual([[`Test database ${left} was left behind by some.spec.ts; removed.`]]);
  });

  it('puts the run of the global setup into the names it hands out', () => {
    expect(process.env.ATT_TEST_RUN).toMatch(/^[0-9a-f]{8}$/);
    expect(testDatabaseName('t_1')).toContain(`att_t_1_${process.env.ATT_TEST_RUN}_`);
  });
});
