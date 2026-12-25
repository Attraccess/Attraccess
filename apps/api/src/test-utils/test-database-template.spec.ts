import { closeTestDataSource, createTestDataSource } from './test-database';
import {
  currentTemplateName,
  databaseComment,
  parseRecord,
  quoteIdent,
  withAdmin,
  writeRecord,
} from './test-database-server';

// A template and locks of this run's own: the real ones are shared with every run on the server.
jest.mock('./test-database-server', () => {
  const run = process.env.ATT_TEST_RUN as string;
  return {
    ...jest.requireActual('./test-database-server'),
    currentTemplateName: () => `att_tpl_${run}`,
    TEMPLATE_BUILD_LOCK: parseInt(run, 16) * 10 + 1,
    TEMPLATE_CLONE_LOCK: parseInt(run, 16) * 10 + 2,
  };
});

jest.setTimeout(120_000);

const HOUR = 3_600_000;
const template = currentTemplateName();
const dropTemplate = () => withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(template)}`));
const recordOf = (name: string) =>
  withAdmin(async (admin) => parseRecord((await databaseComment(admin, name)) ?? null));

describe('test database template', () => {
  afterAll(dropTemplate);

  it('is built again when it was removed during the run', async () => {
    await closeTestDataSource(await createTestDataSource());
    await dropTemplate();

    const source = await createTestDataSource();
    try {
      expect(await source.query(`SELECT to_regclass('public."user"') IS NOT NULL AS present`)).toEqual([
        { present: true },
      ]);
    } finally {
      await closeTestDataSource(source);
    }
  });

  it('records when a database was created, and by which spec', async () => {
    const source = await createTestDataSource();
    try {
      const [{ name }] = await source.query('SELECT current_database() AS name');
      const record = await recordOf(name);
      expect(record?.at).toBeGreaterThan(Date.now() - HOUR);
      expect(record?.spec).toBe('apps/api/src/test-utils/test-database-template.spec.ts');
      expect((await recordOf(template))?.at).toBeGreaterThan(Date.now() - HOUR);
    } finally {
      await closeTestDataSource(source);
    }
  });

  it('counts as used again when the next spec file takes it', async () => {
    await closeTestDataSource(await createTestDataSource());
    await withAdmin((admin) => writeRecord(admin, template, { at: Date.now() - 24 * HOUR }));

    // A spec file has a module registry of its own.
    await jest.isolateModulesAsync(async () => {
      const next: typeof import('./test-database') = require('./test-database');
      await next.closeTestDataSource(await next.createTestDataSource());
    });

    expect((await recordOf(template))?.at).toBeGreaterThan(Date.now() - HOUR);
  });
});
