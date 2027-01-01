import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import type { DataSource } from 'typeorm';
import {
  Resource,
  ResourceGroup,
  ResourceIntroductionHistoryItem,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import {
  IntroductionHistoryAction,
  ResourceIntroducerType,
  ResourceType,
  ResourceUsageAction,
} from '@attraccess/application-models';
import { TypeOrmResourceIntroducerStore } from './resource-introducer-store.adapter';
import { TypeOrmResourceIntroductionStore } from './resource-introduction-store.adapter';
import { TypeOrmUserAccessStore } from './user-access-store.adapter';

describe('user access store on real PostgreSQL', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource();
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  it('reads resources, groups, the user’s introductions, last uses and grants, without deleted resources', async () => {
    const users = source.getRepository(User);
    const alice = await users.save(users.create({ username: 'alice', email: 'alice@example.test' }));
    const bob = await users.save(users.create({ username: 'bob', email: 'bob@example.test' }));
    const resources = source.getRepository(Resource);
    const [saw, drill, gone] = await resources.save(
      ['Saw', 'Drill', 'Gone'].map((name) =>
        resources.create({ name, type: ResourceType.Machine, retrainingMaxAgeDays: 30 }),
      ),
    );
    const groups = source.getRepository(ResourceGroup);
    const wood = await groups.save(groups.create({ name: 'Wood', resources: [saw, drill, gone] }));
    const empty = await groups.save(groups.create({ name: 'Empty' }));

    const introductions = new TypeOrmResourceIntroductionStore(source);
    const direct = await introductions.create(saw.id, alice.id);
    const grant = await introductions.addHistoryItem(direct.id, IntroductionHistoryAction.GRANT, undefined, bob.id);
    const revoke = await introductions.addHistoryItem(direct.id, IntroductionHistoryAction.REVOKE, undefined, bob.id);
    const viaGroup = await introductions.createForGroup(wood.id, alice.id);
    await introductions.create(drill.id, bob.id);
    const introducers = new TypeOrmResourceIntroducerStore(source);
    await introducers.insert(drill.id, alice.id, ResourceIntroducerType.MAINTAINER);
    await introducers.insert(saw.id, bob.id, ResourceIntroducerType.INTRODUCER);

    const usages = source.getRepository(ResourceUsage);
    const used = (resourceId: number, userId: number, endTime: Date | null) =>
      usages.save(
        usages.create({
          resourceId,
          userId,
          startTime: new Date('2030-01-01T00:00:00Z'),
          endTime,
          usageAction: ResourceUsageAction.Usage,
        }),
      );
    await used(saw.id, alice.id, new Date('2030-01-01T01:00:00Z'));
    await used(saw.id, alice.id, new Date('2030-03-01T01:00:00Z'));
    await used(drill.id, bob.id, new Date('2030-04-01T01:00:00Z'));
    await resources.softDelete(gone.id);

    const snapshot = await new TypeOrmUserAccessStore(source).load(alice.id);

    expect(snapshot.resources.map(({ name }) => name)).toEqual(['Drill', 'Saw']);
    expect(snapshot.groups.map(({ id, resourceIds }) => [id, [...resourceIds].sort()])).toEqual([
      [empty.id, []],
      [wood.id, [saw.id, drill.id].sort()],
    ]);
    expect(snapshot.introductions.sort((a, b) => a.id - b.id)).toEqual([
      {
        id: direct.id,
        resourceId: saw.id,
        resourceGroupId: null,
        latest: { action: IntroductionHistoryAction.REVOKE, createdAt: revoke.createdAt },
        trainedAt: grant.createdAt,
      },
      {
        id: viaGroup.id,
        resourceId: null,
        resourceGroupId: wood.id,
        latest: null,
        trainedAt: expect.any(Date),
      },
    ]);
    expect([...snapshot.lastUsedAt]).toEqual([[saw.id, new Date('2030-03-01T01:00:00Z')]]);
    expect(snapshot.grants).toEqual([
      { type: ResourceIntroducerType.MAINTAINER, resourceId: drill.id, resourceGroupId: null },
    ]);
  });

  it('reads the whole retraining rule of resources and groups', async () => {
    const user = await source.getRepository(User).save({ username: 'alice', email: 'alice@example.test' });
    await source.getRepository(Resource).save({
      name: 'Saw',
      type: ResourceType.Machine,
      retrainingMaxAgeDays: 30,
      retrainingMaxInactivityDays: 7,
      retrainingBlocksAccess: true,
    });
    await source.getRepository(ResourceGroup).save({
      name: 'Wood',
      retrainingMaxAgeDays: 90,
      retrainingMaxInactivityDays: 14,
      retrainingBlocksAccess: true,
    });

    const { resources, groups } = await new TypeOrmUserAccessStore(source).load(user.id);

    expect(resources).toEqual([
      expect.objectContaining({
        name: 'Saw',
        retrainingMaxAgeDays: 30,
        retrainingMaxInactivityDays: 7,
        retrainingBlocksAccess: true,
      }),
    ]);
    expect(groups).toEqual([
      expect.objectContaining({
        name: 'Wood',
        retrainingMaxAgeDays: 90,
        retrainingMaxInactivityDays: 14,
        retrainingBlocksAccess: true,
      }),
    ]);
  });

  it('reads the last ended use although a session is running', async () => {
    const user = await source.getRepository(User).save({ username: 'alice', email: 'alice@example.test' });
    const [saw, drill] = await source
      .getRepository(Resource)
      .save(['Saw', 'Drill'].map((name) => ({ name, type: ResourceType.Machine })));
    const ended = new Date('2030-01-01T01:00:00Z');
    const use = { userId: user.id, usageAction: ResourceUsageAction.Usage, isFinalized: true };
    await source.getRepository(ResourceUsage).save([
      { ...use, resourceId: saw.id, startTime: new Date('2030-01-01T00:00:00Z'), endTime: ended },
      { ...use, resourceId: saw.id, startTime: new Date('2030-02-01T00:00:00Z'), endTime: null },
      { ...use, resourceId: drill.id, startTime: new Date('2030-02-01T00:00:00Z'), endTime: null },
    ]);

    const { lastUsedAt } = await new TypeOrmUserAccessStore(source).load(user.id);

    // The drill was never used to the end.
    expect([...lastUsedAt]).toEqual([[saw.id, ended]]);
  });

  it('starts the retraining period at the latest grant after a revocation', async () => {
    const user = await source.getRepository(User).save({ username: 'alice', email: 'alice@example.test' });
    const saw = await source.getRepository(Resource).save({ name: 'Saw', type: ResourceType.Machine });
    const { id } = await new TypeOrmResourceIntroductionStore(source).create(saw.id, user.id);
    const secondGrant = new Date('2030-03-01T00:00:00Z');
    for (const [action, createdAt] of [
      [IntroductionHistoryAction.GRANT, new Date('2030-01-01T00:00:00Z')],
      [IntroductionHistoryAction.REVOKE, new Date('2030-02-01T00:00:00Z')],
      [IntroductionHistoryAction.GRANT, secondGrant],
    ] as const) {
      await source
        .getRepository(ResourceIntroductionHistoryItem)
        .save({ introduction: { id }, performedByUser: { id: user.id }, action, createdAt });
    }

    const { introductions } = await new TypeOrmUserAccessStore(source).load(user.id);

    expect(introductions).toEqual([
      expect.objectContaining({
        id,
        latest: { action: IntroductionHistoryAction.GRANT, createdAt: secondGrant },
        trainedAt: secondGrant,
      }),
    ]);
  });
});
