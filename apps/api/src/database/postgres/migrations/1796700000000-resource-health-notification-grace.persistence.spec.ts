import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { ResourceHealthNotificationGrace1796700000000 } from './1796700000000-resource-health-notification-grace';

jest.setTimeout(120_000);

describe('ResourceHealthNotificationGrace1796700000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new ResourceHealthNotificationGrace1796700000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insert = (name: string) => source.query(`INSERT INTO "resource" (name, type) VALUES ($1, 'machine')`, [name]);
  const settings = () =>
    source.query(`SELECT name, "healthNotificationGracePeriodSeconds" AS grace FROM "resource" ORDER BY name`);

  it('gives every resource that exists before the upgrade 60 seconds', async () => {
    await run('down');
    await insert('laser');
    await insert('mill');

    await run('up');

    expect(await settings()).toEqual([
      { name: 'laser', grace: 60 },
      { name: 'mill', grace: 60 },
    ]);
  });

  it('gives new resources 60 seconds by default and cannot be empty', async () => {
    await insert('lathe');

    expect(await settings()).toEqual([{ name: 'lathe', grace: 60 }]);
    await expect(source.query(`UPDATE "resource" SET "healthNotificationGracePeriodSeconds" = NULL`)).rejects.toThrow(
      /null value/,
    );
  });
});
