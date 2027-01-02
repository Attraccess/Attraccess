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
  applicationName,
  CLEANUP_LOCK,
  connectAdmin,
  databaseComment,
  databaseUrl,
  parseRecord,
  quoteIdent,
  TEMPLATE,
  TEMPLATE_BUILD_LOCK,
  TEMPLATE_CLONE_LOCK,
  TEST_DATABASE,
  testAdminUrl,
  testDatabaseName,
  writeRecord,
} from './test-database-server';

// Locks of this spec's own: holding the real ones would stop every run on the server.
jest.mock('./test-database-server', () => {
  const lock = 10 * require('node:crypto').randomInt(1_000_000, 1_000_000_000);
  return {
    ...jest.requireActual('./test-database-server'),
    TEMPLATE_BUILD_LOCK: lock + 1,
    TEMPLATE_CLONE_LOCK: lock + 2,
    CLEANUP_LOCK: lock + 3,
  };
});

jest.setTimeout(120_000);

/**
 * Every database here carries this token, and every cleanup is narrowed to it (`only`), so the spec never removes
 * anything else from the server, however old the timestamps it writes.
 */
const token = randomBytes(6).toString('hex');
const HOUR = 3_600_000;
/** The cleanup of another run on the server must not see these databases as old: their clock is this far ahead. */
const now = () => Date.now() + TEMPLATE_MAX_IDLE + 24 * HOUR;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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
    created.push(name);
    await admin.query(`CREATE DATABASE ${quoteIdent(name)}`);
    if (ageMs !== undefined) await writeRecord(admin, name, { at: now() - ageMs, spec: 'some.spec.ts' });
    return name;
  };
  const existing = async (names: string[]): Promise<string[]> => {
    const { rows } = await admin.query('SELECT datname FROM pg_database WHERE datname = ANY($1)', [names]);
    return names.filter((name) => rows.some((row) => row.datname === name));
  };
  const recordOf = async (name: string) => parseRecord((await databaseComment(admin, name)) ?? null);
  const cleanUp = (options: StaleCleanupOptions = {}) =>
    removeStaleTestDatabases({
      only: (name) => name.includes(token),
      now,
      // A loaded server drops slowly: the bound per run must not cut these tests short.
      maxMs: 90_000,
      warn: jest.fn(),
      ...options,
    });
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

    const warn = jest.fn();
    expect((await cleanUp({ keep: [current], warn }))?.sort()).toEqual([...stale].sort());

    expect(await existing([...stale, ...fresh])).toEqual(fresh);
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/^Test databases on \S+:\d+: removed 9 left by earlier test runs\.$/)],
    ]);
  });

  it('records a database without a time record first and counts its age from there', async () => {
    const unrecorded = await create(`att_t_1_${suffix()}`);
    const template = await create(templateName());

    // By the real clock: the cleanup of a run beside this one may be the first to see them.
    await cleanUp({ now: Date.now });

    expect(await existing([unrecorded, template])).toEqual([unrecorded, template]);
    for (const name of [unrecorded, template]) expect((await recordOf(name))?.at).toBeGreaterThan(Date.now() - HOUR);
  });

  it('leaves a database that somebody commented on alone', async () => {
    const name = await create(`att_t_1_${suffix()}`);
    await admin.query(`COMMENT ON DATABASE ${quoteIdent(name)} IS 'keep: reproduces a bug'`);

    await cleanUp();

    expect(await databaseComment(admin, name)).toBe('keep: reproduces a bug');
  });

  it.each([
    'postgres',
    'attraccess_x',
    'attraccess_t_1_ab',
    'attraccess_hil_1_ab',
    'attxt_1',
    'attXt_1_ab',
    'att_other_1_ab',
    'att_t_notes',
    'att_t_1_ab_keep',
    'att_t_1_ab\n',
    'att_tpl_ab_keep',
    'my_att_t_1_ab',
    'ATT_T_1_AB',
  ])('does not take %j for a test database', (name) => {
    expect(TEST_DATABASE.test(name) || TEMPLATE.test(name)).toBe(false);
  });

  it('never removes a name outside the allow-list', async () => {
    const name = await create(`attraccess_x_${token}`, TEST_DATABASE_MAX_AGE + HOUR);

    await cleanUp({ only: (candidate) => candidate.includes(token) || candidate === 'postgres' });

    expect(await existing([name, 'postgres'])).toEqual([name, 'postgres']);
  });

  it('refuses to hand out a name that the cleanup would not know', () => {
    expect(() => testDatabaseName('new_kind')).toThrow('TEST_DATABASE');
  });

  it('leaves a database with an open connection, however old', async () => {
    const name = await create(`att_t_1_${suffix()}`, TEMPLATE_MAX_IDLE);
    const warn = jest.fn();
    const connection = new Client({ connectionString: databaseUrl(testAdminUrl(), name) });
    await connection.connect();
    try {
      await cleanUp({ only: (candidate) => candidate === name, warn });
      expect(await existing([name])).toEqual([name]);
      // Skipped, not refused by the server.
      expect(warn).not.toHaveBeenCalled();
    } finally {
      await connection.end();
    }
  });

  it.each([
    ['builds', TEMPLATE_BUILD_LOCK],
    ['clones', TEMPLATE_CLONE_LOCK],
  ])('leaves templates alone while a run %s one', async (_, lock) => {
    const name = await create(templateName(), TEMPLATE_MAX_IDLE + HOUR);
    const warn = jest.fn();
    const run = await connectAdmin();
    try {
      await run.query('SELECT pg_advisory_lock($1)', [lock]);
      await cleanUp({ only: (candidate) => candidate === name, warn });
      expect(await existing([name])).toEqual([name]);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      await run.end();
    }
  });

  it('keeps a template that a run used while the cleanup waited for it', async () => {
    const name = await create(templateName(), TEMPLATE_MAX_IDLE + HOUR);
    const run = await connectAdmin();
    try {
      await run.query('SELECT pg_advisory_lock($1)', [TEMPLATE_CLONE_LOCK]);
      const cleaning = cleanUp({ only: (candidate) => candidate === name });
      await sleep(500);
      await writeRecord(run, name, { at: now() });
      await run.query('SELECT pg_advisory_unlock($1)', [TEMPLATE_CLONE_LOCK]);
      expect(await cleaning).toEqual([]);
      expect(await existing([name])).toEqual([name]);
    } finally {
      await run.end();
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
    const password = randomBytes(12).toString('hex');
    await admin.query(
      `CREATE ROLE ${role} LOGIN PASSWORD '${password}' VALID UNTIL '${new Date(Date.now() + HOUR).toISOString()}'`,
    );
    const restricted = new URL(testAdminUrl());
    restricted.username = role;
    restricted.password = password;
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
    await removeStaleTestDatabases({ adminUrl: nowhere.replace('127.0.0.1', 'localhost'), warn });
    expect(warn.mock.calls).toEqual(Array(2).fill([expect.stringContaining('skipped: ')]));
    for (const [message] of warn.mock.calls) expect(message).toContain('ECONNREFUSED');
    warn.mockClear();
    await removeRunDatabases({ run: token, adminUrl: nowhere, warn });
    expect(warn).not.toHaveBeenCalled();
  });

  it('removes at the end of a run exactly what that run left, and names the spec', async () => {
    const run = randomBytes(4).toString('hex');
    const left = [await create(`att_t_1_${run}_${token}`, 0), await create(`att_t_2_${run}_${token}`, 0)];
    const connection = new Client({ connectionString: databaseUrl(testAdminUrl(), left[0]) });
    connection.on('error', () => undefined);
    await connection.connect();
    const others = [
      await create(`att_t_1_${randomBytes(4).toString('hex')}_${token}`, 0),
      await create(`attraccess_${run}_${token}`, 0),
    ];
    const warn = jest.fn();

    await removeRunDatabases({ run, warn });
    await connection.end().catch(() => undefined);

    expect(await existing([...left, ...others])).toEqual(others);
    expect(warn.mock.calls).toEqual([[`some.spec.ts left 2 test database(s) behind; removed: ${left.join(', ')}`]]);
  });

  describe('while a helper of the run is still at work', () => {
    let run: string;
    let helper: Client;
    beforeEach(async () => {
      run = randomBytes(4).toString('hex');
      helper = new Client({ connectionString: testAdminUrl(), application_name: applicationName(run) });
      await helper.connect();
    });
    afterEach(() => helper.end());

    it('waits for the database it is creating', async () => {
      const cleaning = removeRunDatabases({ run, warn: jest.fn() });
      await sleep(500);
      const late = await create(`att_t_1_${run}_${token}`, 0);
      await helper.end();
      await cleaning;

      expect(await existing([late])).toEqual([]);
    });

    it('survives losing its connection', async () => {
      const warn = jest.fn();
      const cleaning = removeRunDatabases({ run, warn });
      // The cleanup polls for the helper; its connection is the one whose last query names it.
      const cut = async () =>
        (
          await admin.query(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
              WHERE application_name = $1 AND pid <> pg_backend_pid() AND query LIKE '%WHERE application_name = %'`,
            [applicationName()],
          )
        ).rowCount;
      while (!(await cut())) await sleep(20);
      await cleaning;

      expect(warn.mock.calls).toEqual([[expect.stringContaining('cleanup skipped: ')]]);
    });
  });

  it('puts the run of the global setup into the names it hands out', () => {
    expect(process.env.ATT_TEST_RUN).toMatch(/^[0-9a-f]{8}$/);
    expect(testDatabaseName('t_1')).toContain(`att_t_1_${process.env.ATT_TEST_RUN}_`);
  });
});
