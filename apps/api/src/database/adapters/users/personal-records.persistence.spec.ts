import { ResourceType, ResourceUsageAction } from '@attraccess/application-models';
import { NFCCard, NFCCardPendingChange, Resource, ResourceUsage, User } from '@attraccess/database-entities';
import type { DataSource, EntityManager } from 'typeorm';
import { CardOwnerDeletedError } from '../../../attractap/card-store.port';
import { UserNotFoundException } from '../../../exceptions/user.notFound.exception';
import { publishedState } from '../../../resources/usage/sessions/published-state';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmAttractapCardStore } from '../attractap/typeorm-card.store';
import { EntityManagerResolver } from '../entity-manager-resolver';
import { TypeOrmUsageSessionStore } from '../usage/typeorm-usage-session.store';
import { legacyEngineTransactionScope } from '../common/legacy-engine-transaction';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import {
  expectPersonalRecordsRemoved,
  KEPT_TABLES,
  OTHER_TABLES,
  REMOVED_TABLES,
  rowsOf,
  seedPersonalRecords,
} from './personal-records.test-fixture';
import { TypeOrmUserStore } from './typeorm-user.store';

jest.setTimeout(60_000);

describe('records of a deleted account (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource();
  });
  afterEach(() => closeTestDataSource(source));

  const deleteAccount = (userId: number, manager?: EntityManager) =>
    new TypeOrmUserStore(source, new TransactionContextResolver(source, unitOfWorkFor(source))).anonymizeUser(
      userId,
      { username: 'deleted-user', email: 'deleted-user@deleted.local' },
      manager && legacyEngineTransactionScope(manager),
    );

  const deleteTogether = async (userId: number, manager?: EntityManager) => {
    const store = new TypeOrmUserStore(source, new TransactionContextResolver(source, unitOfWorkFor(source)));
    const users = [{ id: userId, username: 'deleted-user', email: 'deleted-user@deleted.local' }];
    const deleted = manager
      ? await store.anonymizeUsers(users, legacyEngineTransactionScope(manager))
      : await unitOfWorkFor(source).run((context) => store.anonymizeUsers(users, context));
    return { outcome: deleted.length ? 'anonymized' : 'active-usage' };
  };

  it('removes personal records, detaches form images, and keeps history and other people as they are', async () => {
    const people = await seedPersonalRecords(source);
    const before = await rowsOf(source, [...REMOVED_TABLES, ...KEPT_TABLES]);

    expect(await deleteAccount(people.leaver.id)).toMatchObject({ outcome: 'anonymized' });

    await expectPersonalRecordsRemoved(source, people, before);
  });

  it('applies the same rules when several accounts are deleted at once', async () => {
    const people = await seedPersonalRecords(source);
    const before = await rowsOf(source, [...REMOVED_TABLES, ...KEPT_TABLES]);
    const other = await source.getRepository(User).save({ username: 'other', email: 'other@example.test' });
    const card = { uid: '04ff', keyNo: 1, key: 'key', user: { id: other.id } };
    await source.getRepository(NFCCard).save(card);
    const unitOfWork = unitOfWorkFor(source);
    const store = new TypeOrmUserStore(source, new TransactionContextResolver(source, unitOfWork));

    const deleted = await unitOfWork.run((context) =>
      store.anonymizeUsers(
        [people.leaver.id, other.id].map((id) => ({ id, username: `gone-${id}`, email: `gone-${id}@deleted.local` })),
        context,
      ),
    );

    expect(deleted).toHaveLength(2);
    await expectPersonalRecordsRemoved(source, people, before);
  });

  it('has a rule for every table that names a user', async () => {
    const naming: { table: string }[] = await source.query(
      `SELECT relname::text AS "table" FROM pg_constraint JOIN pg_class ON pg_class.oid = conrelid
       WHERE contype = 'f' AND confrelid = '"user"'::regclass
       UNION SELECT table_name::text FROM information_schema.columns
       WHERE table_schema = current_schema() AND column_name = 'userId'`,
    );
    const known = new Set([...REMOVED_TABLES, ...KEPT_TABLES, ...OTHER_TABLES]);
    expect(naming.length).toBeGreaterThan(30);
    expect(naming.map(({ table }) => table).filter((table) => !known.has(table))).toEqual([]);
  });

  describe.each([
    ['one account', (...args: Parameters<typeof deleteAccount>) => deleteAccount(...args)],
    ['several accounts', (...args: Parameters<typeof deleteAccount>) => deleteTogether(...args)],
  ])('with something added at the same moment, deleting %s', (_name, remove) => {
    const cardStore = () =>
      new TypeOrmAttractapCardStore(source.getRepository(NFCCard), source.getRepository(NFCCardPendingChange));
    const waitForLock = async () => {
      for (let attempt = 0; attempt < 500; attempt++) {
        const waiting = await source.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        if (waiting.length) return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error('Nothing waited for a lock');
    };
    /** Runs `first` in an open transaction, starts `second`, which must wait for it, then commits. */
    const overlap = async (first: (manager: EntityManager) => Promise<unknown>, second: () => Promise<unknown>) => {
      const runner = source.createQueryRunner();
      try {
        await runner.startTransaction();
        await first(runner.manager);
        const waiting = second().then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );
        await waitForLock();
        await runner.commitTransaction();
        return await waiting;
      } finally {
        if (runner.isTransactionActive) await runner.rollbackTransaction();
        await runner.release();
      }
    };
    let leaver: User;

    beforeEach(async () => {
      leaver = await source.getRepository(User).save({ username: 'leaver', email: 'leaver@example.test' });
      await cardStore().create(leaver, { uid: '04aa', keyNo: 1, key: 'k1' }, true);
    });

    it('removes a card whose enrollment was not finished yet', async () => {
      const result = await overlap(
        async (manager) => {
          // As the card store does it: the owner first, then their other cards.
          await manager.query(`SELECT 1 FROM "user" WHERE id = $1 FOR NO KEY UPDATE`, [leaver.id]);
          await manager.update(NFCCard, { user: { id: leaver.id } }, { isActive: false });
          await manager.save(NFCCard, { uid: '04bb', keyNo: 1, key: 'k2', user: { id: leaver.id }, isActive: true });
        },
        () => remove(leaver.id),
      );

      expect(result).toMatchObject({ value: { outcome: 'anonymized' } });
      expect(await source.getRepository(NFCCard).count()).toBe(0);
    });

    it('keeps the account when a usage session was just being started', async () => {
      const resource = await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine });

      const result = await overlap(
        (manager) =>
          manager.save(ResourceUsage, {
            ...publishedState,
            resourceId: resource.id,
            userId: leaver.id,
            usageAction: ResourceUsageAction.Usage,
            startTime: new Date(),
          }),
        () => remove(leaver.id),
      );

      expect(result).toMatchObject({ value: { outcome: 'active-usage' } });
      expect(await source.getRepository(NFCCard).count()).toBe(1);
    });

    it('refuses a usage session once the account is being deleted', async () => {
      const resource = await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine });
      const unitOfWork = unitOfWorkFor(source);
      const sessions = new TypeOrmUsageSessionStore(new EntityManagerResolver(unitOfWork, source));
      const draft = { resourceId: resource.id, userId: leaver.id, startTime: new Date(), meterRates: [] };

      const result = await overlap(
        (manager) => remove(leaver.id, manager),
        () => unitOfWork.run((scope) => sessions.createPendingSession(draft as never, scope)),
      );

      expect((result as { error: unknown }).error).toBeInstanceOf(UserNotFoundException);
      expect(await source.getRepository(ResourceUsage).count()).toBe(0);
    });

    it.each([true, false])('refuses a card once the account is being deleted (activate: %s)', async (activate) => {
      const result = await overlap(
        (manager) => remove(leaver.id, manager),
        () => cardStore().create(leaver, { uid: '04bb', keyNo: 1, key: 'k2' }, activate),
      );

      expect((result as { error: unknown }).error).toBeInstanceOf(CardOwnerDeletedError);
      expect(await source.getRepository(NFCCard).count()).toBe(0);
    });
  });

  it('frees the card for another person, in any spelling of its UID', async () => {
    const users = source.getRepository(User);
    const [leaver, next] = await users.save([
      { username: 'leaver', email: 'leaver@example.test' },
      { username: 'next', email: 'next@example.test' },
    ]);
    const cards = new TypeOrmAttractapCardStore(
      source.getRepository(NFCCard),
      source.getRepository(NFCCardPendingChange),
    );
    await cards.create(leaver, { uid: '04AABB', keyNo: 1, key: 'k1' }, true);
    await cards.create(leaver, { uid: '04ccdd', type: 'uid-only', keyNo: null, key: null }, false);

    await deleteAccount(leaver.id);

    expect(await cards.findByUid('04aabb')).toBeUndefined();
    await expect(cards.create(next, { uid: '04aabb', keyNo: 2, key: 'k2' }, true)).resolves.toMatchObject({
      isActive: true,
    });
    await expect(
      cards.create(next, { uid: '04ccdd', type: 'uid-only', keyNo: null, key: null }, false),
    ).resolves.toMatchObject({ type: 'uid-only' });
  });
});
