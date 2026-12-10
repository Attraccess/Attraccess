import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { IntroductionConversations1797000000000 } from './1797000000000-introduction-conversations';

jest.setTimeout(120_000);

describe('IntroductionConversations1797000000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new IntroductionConversations1797000000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insertGroup = (resourceId: number | null, requesterId: number | null) =>
    source.query(`INSERT INTO "conversation" ("introductionResourceId", "introductionRequesterId") VALUES ($1, $2)`, [
      resourceId,
      requesterId,
    ]);

  it('allows one conversation per resource and asker, and any number of 1:1 conversations', async () => {
    await insertGroup(1, 2);
    await insertGroup(1, 3);
    await insertGroup(null, null);
    await insertGroup(null, null);
    await expect(insertGroup(1, 2)).rejects.toThrow('IDX_conversation_introduction');
  });

  it('goes down by removing the group conversations only, and up again', async () => {
    await insertGroup(1, 2);
    await insertGroup(null, null);

    await run('down');
    expect(await source.query('SELECT * FROM "conversation"')).toHaveLength(1);
    expect(await source.query('SELECT * FROM "conversation"')).not.toEqual([
      expect.objectContaining({ introductionResourceId: expect.anything() }),
    ]);

    await run('up');
    await insertGroup(1, 2);
    expect(await source.query('SELECT * FROM "conversation"')).toHaveLength(2);
  });
});
