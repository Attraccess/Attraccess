import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { ScadaFeedPublishValuesAfterBirth1796700000002 } from './1796700000002-scada-feed-publish-values-after-birth';

jest.setTimeout(120_000);

describe('ScadaFeedPublishValuesAfterBirth1796700000002 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new ScadaFeedPublishValuesAfterBirth1796700000002()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insertFeed = async (name: string) => {
    const [{ id }] = await source.query(
      `INSERT INTO "mqtt_server" (name, host, port) VALUES ($1, 'broker', 1883) RETURNING id`,
      [name],
    );
    await source.query(
      `INSERT INTO "scada_feed" ("mqttServerId", "groupId", "edgeNodeId", "categories", "pseudonymSecret")
       VALUES ($1, 'Attraccess', $2, '{}', 'secret')`,
      [id, name],
    );
  };
  const feeds = () =>
    source.query(
      `SELECT "edgeNodeId" AS node, "publishValuesAfterBirth" AS "values" FROM "scada_feed" ORDER BY "edgeNodeId"`,
    );

  it('switches the values after births on for every feed that exists before the upgrade', async () => {
    await run('down');
    await insertFeed('hall');
    await insertFeed('lab');

    await run('up');

    expect(await feeds()).toEqual([
      { node: 'hall', values: true },
      { node: 'lab', values: true },
    ]);
  });

  it('is on for new feeds, cannot be empty, and goes away on down', async () => {
    await insertFeed('shop');

    expect(await feeds()).toEqual([{ node: 'shop', values: true }]);
    await expect(source.query(`UPDATE "scada_feed" SET "publishValuesAfterBirth" = NULL`)).rejects.toThrow(
      /null value/,
    );
    await run('down');
    const columns = await source.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'scada_feed' AND column_name = $1`,
      ['publishValuesAfterBirth'],
    );
    expect(columns).toEqual([]);
  });
});
