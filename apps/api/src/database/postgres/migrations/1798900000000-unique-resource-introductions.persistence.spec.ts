import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { UniqueResourceIntroductions1798900000000 } from './1798900000000-unique-resource-introductions';

jest.setTimeout(60_000);

type Introduction = {
  id: number;
  resourceId?: number;
  resourceGroupId?: number;
  receiverUserId?: number;
  tutorUserId?: number;
  notifiedAt?: string;
  auditedAt?: string;
};

describe('UniqueResourceIntroductions1798900000000 (persistence)', () => {
  let source: DataSource;
  let warn: jest.SpyInstance;

  beforeEach(async () => {
    source = await createTestDataSource();
    await source.query(
      `INSERT INTO "user" (id, username, email) VALUES
         (1, 'alice', 'alice@example.test'), (2, 'bob', 'bob@example.test'), (3, 'tutor', 'tutor@example.test')`,
    );
    await source.query(
      `INSERT INTO "resource" (id, name, type) VALUES (1, 'Laser', 'machine'), (2, 'Lathe', 'machine')`,
    );
    await source.query(`INSERT INTO "resource_group" (id, name) VALUES (1, 'Wood')`);
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await run('down');
  });
  afterEach(async () => {
    warn.mockRestore();
    await closeTestDataSource(source);
  });

  const run = async (direction: 'up' | 'down') => {
    // In a transaction, as the migration track runs each migration (`LOCK TABLE` needs one).
    const runner = source.createQueryRunner();
    try {
      await runner.startTransaction();
      await new UniqueResourceIntroductions1798900000000()[direction](runner);
      await runner.commitTransaction();
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  };
  const introduce = async (rows: Introduction[]) => {
    for (const row of rows) {
      await source.query(
        `INSERT INTO "resource_introduction" (id, "resourceId", "resourceGroupId", "receiverUserId", "tutorUserId",
           "retrainingNotifiedAt", "retrainingRequiredAuditedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          row.id,
          row.resourceId ?? null,
          row.resourceGroupId ?? null,
          row.receiverUserId ?? 1,
          row.tutorUserId ?? null,
          row.notifiedAt ?? null,
          row.auditedAt ?? null,
        ],
      );
    }
  };
  const history = async (rows: [id: number, introductionId: number, action: 'grant' | 'revoke', day: number][]) => {
    for (const [id, introductionId, action, day] of rows) {
      await source.query(
        `INSERT INTO "resource_introduction_history_item" (id, "introductionId", action, "performedByUserId", "createdAt")
         VALUES ($1, $2, $3, 3, $4)`,
        [id, introductionId, action, `2026-01-${String(day).padStart(2, '0')}T00:00:00Z`],
      );
    }
  };
  const introductions = () =>
    source.query(
      `SELECT i.id, i."tutorUserId", i."retrainingNotifiedAt" AS "notifiedAt",
              i."retrainingRequiredAuditedAt" AS "auditedAt",
              (SELECT array_agg(h.action::text ORDER BY h."createdAt", h.id)
               FROM "resource_introduction_history_item" h WHERE h."introductionId" = i.id) AS actions
       FROM "resource_introduction" i ORDER BY i.id`,
    );

  it('merges duplicates of a resource and of a group, with all history, the newest tutor and the latest marks', async () => {
    await introduce([
      { id: 10, resourceId: 1, tutorUserId: 2, notifiedAt: '2026-03-01T00:00:00Z' },
      { id: 11, resourceId: 1, tutorUserId: 3, auditedAt: '2026-04-01T00:00:00Z' },
      { id: 12, resourceId: 1, notifiedAt: '2026-02-01T00:00:00Z', auditedAt: '2026-01-01T00:00:00Z' },
      { id: 20, resourceGroupId: 1, tutorUserId: 3 },
      { id: 21, resourceGroupId: 1, tutorUserId: 2 },
    ]);
    await history([
      [1, 10, 'grant', 1],
      [2, 11, 'grant', 3],
      [3, 12, 'grant', 2],
      [4, 10, 'revoke', 4],
      [5, 20, 'grant', 2],
      [6, 21, 'revoke', 1],
    ]);

    await run('up');

    expect(await introductions()).toEqual([
      {
        id: 10,
        tutorUserId: 3,
        notifiedAt: new Date('2026-03-01T00:00:00Z'),
        auditedAt: new Date('2026-04-01T00:00:00Z'),
        // The withdrawal that covered only one of the entries now ends the introduction.
        actions: ['grant', 'grant', 'grant', 'revoke'],
      },
      { id: 20, tutorUserId: 3, notifiedAt: null, auditedAt: null, actions: ['revoke', 'grant'] },
    ]);
    const message = String(warn.mock.calls[0][0]);
    expect(message).toContain('10 (merged 11, 12)');
    expect(message).toContain('20 (merged 21)');
  });

  it('takes no tutor from a newest grant without one, and keeps the tutor when nothing was granted', async () => {
    await introduce([
      { id: 10, resourceId: 1, tutorUserId: 2 },
      { id: 11, resourceId: 1 },
      { id: 20, resourceGroupId: 1, tutorUserId: 2 },
      { id: 21, resourceGroupId: 1, tutorUserId: 3 },
    ]);
    await history([
      [1, 10, 'grant', 1],
      [2, 11, 'grant', 2],
      [3, 21, 'revoke', 1],
    ]);

    await run('up');

    expect(await introductions()).toMatchObject([
      { id: 10, tutorUserId: null, actions: ['grant', 'grant'] },
      { id: 20, tutorUserId: 2, actions: ['revoke'] },
    ]);
  });

  it('lets another connection add introductions and history only after it is done', async () => {
    await introduce([{ id: 1, resourceId: 1 }]);
    const runner = source.createQueryRunner();
    await runner.startTransaction();
    try {
      await new UniqueResourceIntroductions1798900000000().up(runner);
      for (const insert of [
        `INSERT INTO "resource_introduction" ("resourceId", "receiverUserId") VALUES (2, 2)`,
        `INSERT INTO "resource_introduction_history_item" ("introductionId", action, "performedByUserId") VALUES (1, 'grant', 3)`,
      ]) {
        const blocked = source.transaction(async (manager) => {
          await manager.query(`SET LOCAL lock_timeout = '200ms'`);
          await manager.query(insert);
        });
        await expect(blocked).rejects.toMatchObject({ driverError: { code: '55P03' } });
      }
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });

  it('keeps introductions of other people, resources and groups as they are', async () => {
    await introduce([
      { id: 1, resourceId: 1, tutorUserId: 3 },
      { id: 2, resourceId: 2 },
      { id: 3, resourceId: 1, receiverUserId: 2 },
      { id: 4, resourceGroupId: 1, notifiedAt: '2026-02-01T00:00:00Z' },
      { id: 5, resourceGroupId: 1, receiverUserId: 2 },
    ]);
    await history([[1, 1, 'grant', 1]]);
    const before = await introductions();

    await run('up');

    expect(await introductions()).toEqual(before);
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses a second introduction until down drops the indexes', async () => {
    await run('up');
    await introduce([
      { id: 1, resourceId: 1 },
      { id: 2, resourceGroupId: 1 },
    ]);
    await expect(introduce([{ id: 3, resourceId: 1 }])).rejects.toMatchObject({
      driverError: { constraint: 'UQ_resource_introduction_resource_receiver' },
    });
    await expect(introduce([{ id: 4, resourceGroupId: 1 }])).rejects.toMatchObject({
      driverError: { constraint: 'UQ_resource_introduction_group_receiver' },
    });

    await run('down');
    await introduce([{ id: 3, resourceId: 1 }]);
    expect(await introductions()).toHaveLength(3);
  });
});
