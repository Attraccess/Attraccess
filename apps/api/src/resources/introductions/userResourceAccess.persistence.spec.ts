import { IntroductionHistoryAction, ResourceIntroducerType, ResourceType } from '@attraccess/application-models';
import { Resource, ResourceGroup, ResourceIntroducer, User } from '@attraccess/database-entities';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { DataSource } from 'typeorm';
import { TypeOrmResourceGroupStore } from '../../database/adapters/resources/resource-group-store.adapter';
import { TypeOrmResourceIntroductionStore } from '../../database/adapters/resources/resource-introduction-store.adapter';
import { TypeOrmResourceStore } from '../../database/adapters/resources/resource-store.adapter';
import { TypeOrmUserAccessStore } from '../../database/adapters/resources/user-access-store.adapter';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { TransactionContextResolver } from '../../database/adapters/transaction-context';
import { TypeOrmRbacStore } from '../../database/adapters/users/typeorm-rbac.store';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import { closeTestDataSource, createTestDataSource } from '../../test-utils/test-database';
import { RbacService } from '../../users-and-auth/rbac/rbac.service';
import { ResourceGroupsService } from '../groups/resourceGroups.service';
import { ResourceRetrainingService } from '../retraining/resourceRetraining.service';
import { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import { UserResourceAccessService } from './userResourceAccess.service';

const HIDDEN_NAME = 'Secret club';

/** The groups a viewer may see are decided by SQL, so the rule is checked with the real stores and services. */
describe('hidden groups in the resource access of a user (persistence)', () => {
  let source: DataSource;
  let service: UserResourceAccessService;
  let target: User;
  let viewer: User;
  let saw: Resource;
  let hidden: ResourceGroup;
  let visible: ResourceGroup;

  beforeEach(async () => {
    source = await createTestDataSource();
    const introductions = new TypeOrmResourceIntroductionStore(source);
    const uow = unitOfWorkFor(source);
    const audit = { record: jest.fn() } as never;
    const events = new EventEmitter2();
    service = new UserResourceAccessService(
      new TypeOrmUserAccessStore(source),
      introductions,
      // Only its evaluation rules are used here, which read nothing.
      new ResourceRetrainingService(null, null, null, null, null, null, null),
      new ResourceGroupsService(new TypeOrmResourceGroupStore(source), events, null, audit, null, uow),
      new ResourceListVisibilityService(
        { getResourceListVisibility: async () => 'permitted-only' } as never,
        new TypeOrmResourceStore(source),
      ),
      new RbacService(
        new TypeOrmRbacStore(source, new TransactionContextResolver(source, uow)),
        uow,
        events,
        null,
        audit,
      ),
    );

    [target, viewer] = await source
      .getRepository(User)
      .save(['target', 'viewer'].map((username) => ({ username, email: `${username}@example.test` })));
    saw = await source.getRepository(Resource).save({ name: 'Saw', type: ResourceType.Machine });
    [hidden, visible] = await source.getRepository(ResourceGroup).save([
      { name: HIDDEN_NAME, isHidden: true, resources: [saw] },
      { name: 'Wood', isHidden: false, resources: [saw] },
    ]);
    for (const group of [hidden, visible]) {
      const { id } = await introductions.createForGroup(group.id, target.id);
      await introductions.addHistoryItem(id, IntroductionHistoryAction.GRANT, undefined, viewer.id);
    }
  });

  afterEach(() => closeTestDataSource(source));

  const makeIntroducerOfHidden = (user: User) =>
    source
      .getRepository(ResourceIntroducer)
      .save({ resourceGroupId: hidden.id, userId: user.id, type: ResourceIntroducerType.INTRODUCER });

  /** Both answers about the target for the viewer with these permissions. */
  const read = async (...permissions: string[]) => {
    const as = { id: viewer.id, effectivePermissions: new Set(permissions) } as unknown as AuthenticatedUser;
    return {
      access: await service.getAccess(target.id, as),
      introductions: await service.getIntroductions(target.id, as),
    };
  };
  type Answers = Awaited<ReturnType<typeof read>>;

  const expectHidden = ({ access, introductions }: Answers) => {
    expect(JSON.stringify(access)).not.toContain(HIDDEN_NAME);
    expect(JSON.stringify(introductions)).not.toContain(HIDDEN_NAME);
    expect(access.groups.map(({ id }) => id)).toEqual([visible.id]);
    expect(access.resources).toHaveLength(1);
    expect(access.resources[0]).toMatchObject({ id: saw.id, groupIds: [visible.id] });
    // The way in through the hidden group still counts, without saying which group it is.
    const paths = access.resources[0].groupIntroductions;
    expect(paths).toHaveLength(2);
    expect(paths).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ groupId: null, isGranted: true }),
        expect.objectContaining({ groupId: visible.id, isGranted: true }),
      ]),
    );
    expect(introductions.map(({ resourceGroup }) => resourceGroup)).toEqual([
      { id: visible.id, name: 'Wood', resources: [{ id: saw.id, name: 'Saw' }] },
    ]);
  };

  const expectShown = ({ access, introductions }: Answers) => {
    const both = [hidden.id, visible.id].sort((a, b) => a - b);
    const sorted = (ids: number[]) => [...ids].sort((a, b) => a - b);
    expect(access.groups.map(({ name }) => name)).toEqual([HIDDEN_NAME, 'Wood']);
    expect(sorted(access.resources[0].groupIds)).toEqual(both);
    expect(sorted(access.resources[0].groupIntroductions.map(({ groupId }) => groupId))).toEqual(both);
    expect(introductions.map(({ resourceGroup }) => resourceGroup.name).sort()).toEqual([HIDDEN_NAME, 'Wood']);
  };

  it('keeps the hidden group from a viewer with only resources.access.manage', async () => {
    expectHidden(await read('resources.access.manage'));
  });

  it('keeps it hidden when the target introduces for the group and the viewer is not part of it', async () => {
    await makeIntroducerOfHidden(target);

    const answers = await read('resources.access.manage');

    expectHidden(answers);
    expect(answers.access.resources[0].isIntroducer).toBe(true);
  });

  it('shows it to a viewer with resources.update', async () => {
    expectShown(await read('resources.update'));
  });

  it('shows it to a viewer who is introducer of the group', async () => {
    await makeIntroducerOfHidden(viewer);

    expectShown(await read('resources.access.manage'));
  });

  it('rejects an unknown user', async () => {
    const as = { id: viewer.id, effectivePermissions: new Set(['resources.update']) } as unknown as AuthenticatedUser;

    await expect(service.getAccess(999_999, as)).rejects.toThrow(UserNotFoundException);
    await expect(service.getIntroductions(999_999, as)).rejects.toThrow(UserNotFoundException);
  });
});
