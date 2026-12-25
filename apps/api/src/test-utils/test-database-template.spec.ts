import { closeTestDataSource, createTestDataSource } from './test-database';
import { quoteIdent, TEMPLATE_CLONE_LOCK, withAdmin } from './test-database-server';

// A template of this spec's own: the real one is shared with every run on the server.
const mockTemplate = `att_tpl_${require('node:crypto').randomBytes(8).toString('hex')}`;
jest.mock('./test-database-server', () => ({
  ...jest.requireActual('./test-database-server'),
  currentTemplateName: () => mockTemplate,
}));

jest.setTimeout(120_000);

const dropTemplate = () =>
  withAdmin(async (admin) => {
    await admin.query('SELECT pg_advisory_lock($1)', [TEMPLATE_CLONE_LOCK]);
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(mockTemplate)}`);
  });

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
});
