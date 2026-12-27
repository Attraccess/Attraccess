import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { EntityNotFoundError, type DataSource } from 'typeorm';
import type { ExecutionContext } from '@nestjs/common';
import { Resource, ResourceGroup, User } from '@attraccess/database-entities';
import { IntroductionHistoryAction, ResourceIntroducerType, ResourceType } from '@attraccess/application-models';
import { TypeOrmResourceGroupIntroducerStore, TypeOrmResourceGroupStore } from './resource-group-store.adapter';
import { TypeOrmResourceIntroductionStore } from './resource-introduction-store.adapter';
import { legacyEngineTransactionScope } from '../common/legacy-engine-transaction';
import { IsResourceGroupIntroducerGuard } from '../../../resources/groups/introductions/isIntroducerGuard';

describe('resource group stores on real PostgreSQL', () => {
  let source: DataSource;
  let groups: TypeOrmResourceGroupStore;
  let introducers: TypeOrmResourceGroupIntroducerStore;
  let resourceId: number;
  let userId: number;

  const newGroup = (name: string, isHidden = false) =>
    groups.create({
      name,
      description: null,
      retrainingMaxAgeDays: null,
      retrainingMaxInactivityDays: null,
      retrainingBlocksAccess: false,
      isHidden,
    });

  beforeEach(async () => {
    source = await createTestDataSource();
    groups = new TypeOrmResourceGroupStore(source);
    introducers = new TypeOrmResourceGroupIntroducerStore(source);
    const resources = source.getRepository(Resource);
    resourceId = (await resources.save(resources.create({ name: 'Laser', type: ResourceType.Machine }))).id;
    const users = source.getRepository(User);
    userId = (await users.save(users.create({ username: 'alice', email: 'alice@example.test' }))).id;
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  it('creates, updates and deletes groups', async () => {
    const group = await newGroup('Wood');
    expect(group).toMatchObject({ name: 'Wood', isHidden: false, retrainingBlocksAccess: false });

    const updated = await groups.update(group.id, {
      name: 'Metal',
      description: 'Hot',
      retrainingMaxAgeDays: 30,
      retrainingMaxInactivityDays: null,
      retrainingBlocksAccess: true,
      isHidden: true,
    });
    expect(updated).toMatchObject({ name: 'Metal', retrainingMaxAgeDays: 30, isHidden: true });
    expect(await groups.findById(group.id)).toMatchObject({ name: 'Metal' });
    expect(await groups.findById(group.id)).not.toHaveProperty('resources');

    expect(await groups.delete(group.id)).toBe(1);
    expect(await groups.delete(group.id)).toBe(0);
    expect(await groups.findById(group.id)).toBeNull();
  });

  it('adds and removes group members and finds the groups of a resource', async () => {
    const group = await newGroup('Wood');
    expect(await groups.resourceExists(resourceId)).toBe(true);
    expect(await groups.resourceExists(999)).toBe(false);

    await groups.addResource(group.id, resourceId);
    expect((await groups.findById(group.id, true))?.resources).toEqual([{ id: resourceId }]);
    expect((await groups.groupsOfResource(resourceId)).map((item) => item.id)).toEqual([group.id]);
    await source.transaction(async (manager) => {
      expect(await groups.groupsOfResource(resourceId, legacyEngineTransactionScope(manager))).toHaveLength(1);
    });

    await groups.removeResource(group.id, resourceId);
    expect((await groups.findById(group.id, true))?.resources).toEqual([]);
    expect(await groups.groupsOfResource(resourceId)).toEqual([]);
  });

  it('keeps repeated member changes harmless and refuses a missing group or resource', async () => {
    const group = await newGroup('Wood');
    await groups.addResource(group.id, resourceId);
    await groups.addResource(group.id, resourceId);
    expect((await groups.findById(group.id, true))?.resources).toEqual([{ id: resourceId }]);
    await groups.removeResource(group.id, resourceId);
    await groups.removeResource(group.id, resourceId);
    expect((await groups.findById(group.id, true))?.resources).toEqual([]);

    await expect(groups.addResource(999, resourceId)).rejects.toBeInstanceOf(EntityNotFoundError);
    await expect(groups.addResource(group.id, 999)).rejects.toBeInstanceOf(EntityNotFoundError);
    await expect(groups.removeResource(999, resourceId)).rejects.toBeInstanceOf(EntityNotFoundError);
  });

  describe('concurrent member changes of one group', () => {
    let groupId: number;
    let ids: number[];

    beforeEach(async () => {
      groupId = (await newGroup('Wood')).id;
      const resources = source.getRepository(Resource);
      ids = (
        await resources.save(['A', 'B', 'C', 'D'].map((name) => resources.create({ name, type: ResourceType.Machine })))
      ).map((resource) => resource.id);
    });

    /** Lets the addition of `resource` read the group, commits `other` in between, then lets the addition go on. */
    const whileAdding = async (resource: number, other: () => Promise<void>) => {
      const resources = source.getRepository(Resource);
      const find = resources.findOneByOrFail.bind(resources);
      let release: () => void = () => undefined;
      const released = new Promise<void>((resolve) => (release = resolve));
      const reached = new Promise<void>((resolve) => {
        jest.spyOn(resources, 'findOneByOrFail').mockImplementationOnce(async (where) => {
          resolve();
          await released;
          return find(where);
        });
      });
      const adding = groups.addResource(groupId, resource);
      await reached;
      await other();
      release();
      await adding;
    };
    /** The same for a removal, which goes on after it found the group. */
    const whileRemoving = async (resource: number, other: () => Promise<void>) => {
      const repository = source.getRepository(ResourceGroup);
      const find = repository.findOneByOrFail.bind(repository);
      jest.spyOn(repository, 'findOneByOrFail').mockImplementationOnce(async (where) => {
        const group = await find(where);
        await other();
        return group;
      });
      await groups.removeResource(groupId, resource);
    };
    const members = async () =>
      ((await groups.findById(groupId, true))?.resources ?? []).map(({ id }) => id).sort((a, b) => a - b);

    it('keeps a resource added meanwhile', async () => {
      await whileAdding(ids[0], () => groups.addResource(groupId, ids[1]));
      expect(await members()).toEqual([ids[0], ids[1]]);
    });

    it('does not bring back a resource removed meanwhile', async () => {
      await groups.addResource(groupId, ids[1]);
      await whileAdding(ids[0], () => groups.removeResource(groupId, ids[1]));
      expect(await members()).toEqual([ids[0]]);
    });

    it('keeps a resource added during a removal', async () => {
      await groups.addResource(groupId, ids[0]);
      const added = jest.fn(() => groups.addResource(groupId, ids[1]));
      await whileRemoving(ids[0], added);
      expect(added).toHaveBeenCalledTimes(1);
      expect(await members()).toEqual([ids[1]]);
    });

    it('applies parallel additions and removals, also of the same resource', async () => {
      await groups.addResource(groupId, ids[0]);
      await Promise.all([
        groups.removeResource(groupId, ids[0]),
        groups.removeResource(groupId, ids[0]),
        ...[ids[1], ids[2], ids[3], ids[3]].map((id) => groups.addResource(groupId, id)),
      ]);
      expect(await members()).toEqual(ids.slice(1));
    });
  });

  it('shows hidden groups only to members: an introducer grant or a granted introduction', async () => {
    const visible = await newGroup('Open');
    const hidden = await newGroup('Secret', true);
    const visibility = { userId, canUpdateResources: false };

    expect((await groups.listVisible(visibility)).map((item) => item.id)).toEqual([visible.id]);
    expect((await groups.listVisible({ userId, canUpdateResources: true })).map((item) => item.id)).toEqual([
      visible.id,
      hidden.id,
    ]);
    expect(await groups.userIsPartOfGroup(hidden.id, userId)).toBe(false);

    await introducers.insert(hidden.id, userId, ResourceIntroducerType.MAINTAINER);
    expect(await groups.userIsPartOfGroup(hidden.id, userId)).toBe(true);
    expect((await groups.listVisible(visibility)).map((item) => item.id).sort()).toEqual(
      [visible.id, hidden.id].sort(),
    );
  });

  it('counts a granted introduction as membership and a later revoke as none', async () => {
    const hidden = await newGroup('Secret', true);
    const introductions = new TypeOrmResourceIntroductionStore(source);
    const introduction = await introductions.createForGroup(hidden.id, userId);
    await introductions.addHistoryItem(introduction.id, IntroductionHistoryAction.GRANT, undefined, userId);
    expect(await groups.userIsPartOfGroup(hidden.id, userId)).toBe(true);
    expect(await introductions.findOfGroupUser(hidden.id, userId)).toMatchObject({ id: introduction.id });
    expect((await introductions.listForGroup(hidden.id))[0].history).toHaveLength(1);

    await introductions.addHistoryItem(introduction.id, IntroductionHistoryAction.REVOKE, undefined, userId);
    expect(await groups.userIsPartOfGroup(hidden.id, userId)).toBe(false);
    expect(await introductions.historyOfGroupUser(hidden.id, userId)).toHaveLength(2);
  });

  it('keeps one grant per introducer role and lists them with their users', async () => {
    const group = await newGroup('Wood');
    const grant = await introducers.insert(group.id, userId, ResourceIntroducerType.INTRODUCER);

    expect(await introducers.find(group.id, userId, ResourceIntroducerType.INTRODUCER)).toMatchObject({ id: grant.id });
    expect(await introducers.find(group.id, userId, ResourceIntroducerType.MAINTAINER)).toBeNull();
    const [listed] = await introducers.list(group.id);
    expect(listed.user?.username).toBe('alice');
    expect(JSON.stringify(listed)).not.toContain('example.test');

    await introducers.remove(grant.id);
    expect(await introducers.list(group.id)).toEqual([]);
    expect(await introducers.findGroupName(group.id)).toBe('Wood');
    expect(await introducers.findGroupName(999)).toBeNull();
  });

  it.each(['GET', 'POST'])('lets introducers, but not maintainers, manage group introductions (%s)', async (method) => {
    const group = await newGroup('Wood');
    const guard = new IsResourceGroupIntroducerGuard(introducers);
    const request = {
      user: { id: userId, effectivePermissions: new Set() },
      method,
      params: { groupId: String(group.id) },
    };
    const context = { switchToHttp: () => ({ getRequest: () => request }) } as ExecutionContext;

    await introducers.insert(group.id, userId, ResourceIntroducerType.MAINTAINER);
    expect(await guard.canActivate(context)).toBe(false);

    await introducers.insert(group.id, userId, ResourceIntroducerType.INTRODUCER);
    expect(await guard.canActivate(context)).toBe(true);
  });
});
