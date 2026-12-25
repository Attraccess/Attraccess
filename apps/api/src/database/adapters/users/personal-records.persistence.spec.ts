import { NFCCard, NFCCardPendingChange, User } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmAttractapCardStore } from '../attractap/typeorm-card.store';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { TransactionContextResolver } from '../transaction-context';
import {
  expectPersonalRecordsRemoved,
  KEPT_TABLES,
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

  const deleteAccount = (userId: number) =>
    new TypeOrmUserStore(source, new TransactionContextResolver(source, unitOfWorkFor(source))).anonymizeUser(userId, {
      username: 'deleted-user',
      email: 'deleted-user@deleted.local',
    });

  it('removes personal records, detaches form images, and keeps history and other people as they are', async () => {
    const people = await seedPersonalRecords(source);
    const before = await rowsOf(source, [...REMOVED_TABLES, ...KEPT_TABLES]);

    expect(await deleteAccount(people.leaver.id)).toMatchObject({ outcome: 'anonymized' });

    await expectPersonalRecordsRemoved(source, people, before);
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
