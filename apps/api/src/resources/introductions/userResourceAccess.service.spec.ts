import { createMock } from '@golevelup/ts-jest';
import {
  IntroductionHistoryAction,
  ResourceIntroducerType,
  type UserAccessIntroductionRecord,
  type UserAccessSnapshot,
} from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { UserNotFoundException } from '../../exceptions/user.notFound.exception';
import type { RbacService } from '../../users-and-auth/rbac/rbac.service';
import type { ResourceGroupsService } from '../groups/resourceGroups.service';
import { ResourceRetrainingService } from '../retraining/resourceRetraining.service';
import type { ResourceListVisibilityService } from '../visibility/resource-list-visibility.service';
import type { ResourceIntroductionStore } from './resource-introduction-store.port';
import type { UserAccessStore } from './user-access-store.port';
import { UserResourceAccessService } from './userResourceAccess.service';

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
const noRule = { retrainingMaxAgeDays: null, retrainingMaxInactivityDays: null, retrainingBlocksAccess: false };
const maxAge = (days: number, blocks = true) => ({
  retrainingMaxAgeDays: days,
  retrainingMaxInactivityDays: null,
  retrainingBlocksAccess: blocks,
});
const viewer = { id: 1, effectivePermissions: new Set(['resources.access.manage']) } as unknown as AuthenticatedUser;

let nextId = 100;
function introduction(
  target: { resourceId?: number; resourceGroupId?: number },
  trainedDaysAgo: number,
  action: IntroductionHistoryAction | null = IntroductionHistoryAction.GRANT,
): UserAccessIntroductionRecord {
  return {
    id: nextId++,
    resourceId: target.resourceId ?? null,
    resourceGroupId: target.resourceGroupId ?? null,
    latest: action ? { action, createdAt: daysAgo(trainedDaysAgo) } : null,
    trainedAt: daysAgo(trainedDaysAgo),
  };
}

function setup(snapshot: Partial<UserAccessSnapshot>, visibleGroupIds?: number[], permissions: string[] = []) {
  const full: UserAccessSnapshot = {
    resources: [],
    groups: [],
    introductions: [],
    lastUsedAt: new Map(),
    grants: [],
    ...snapshot,
  };
  const store = createMock<UserAccessStore>({ load: jest.fn().mockResolvedValue(full) });
  const introductions = createMock<ResourceIntroductionStore>();
  const groups = createMock<ResourceGroupsService>();
  groups.getMany.mockResolvedValue((visibleGroupIds ?? full.groups.map(({ id }) => id)).map((id) => ({ id }) as never));
  const rbac = createMock<RbacService>();
  rbac.userExists.mockResolvedValue(true);
  rbac.getEffectivePermissions.mockResolvedValue(new Set(permissions));
  const retraining = new ResourceRetrainingService(null, null, null, null, null, null, null);
  const service = new UserResourceAccessService(
    store,
    introductions,
    retraining,
    groups,
    createMock<ResourceListVisibilityService>(),
    rbac,
  );
  return { service, store, introductions, rbac };
}

const resourceOf = (id: number, name: string, policy = noRule) => ({ id, name, ...policy });
const groupOf = (id: number, name: string, resourceIds: number[], policy = noRule) => ({
  id,
  name,
  resourceIds,
  ...policy,
});

describe('UserResourceAccessService', () => {
  it('answers 404 for an unknown or deleted user', async () => {
    const { service, rbac, store } = setup({});
    rbac.userExists.mockResolvedValue(false);

    await expect(service.getAccess(5, viewer)).rejects.toThrow(UserNotFoundException);
    await expect(service.getIntroductions(5, viewer)).rejects.toThrow(UserNotFoundException);
    expect(store.load).not.toHaveBeenCalled();
  });

  it('lists every resource and group with the direct and group introductions, revoked ones included', async () => {
    const { service } = setup({
      resources: [resourceOf(1, 'Drill'), resourceOf(2, 'Saw'), resourceOf(3, 'Loose')],
      groups: [groupOf(10, 'Wood', [1, 2]), groupOf(11, 'Empty', [])],
      introductions: [
        introduction({ resourceGroupId: 10 }, 5),
        introduction({ resourceId: 2 }, 3, IntroductionHistoryAction.REVOKE),
        introduction({ resourceId: 3 }, 1, null),
      ],
    });

    const access = await service.getAccess(5, viewer);

    expect(access.mayUseEveryResource).toBe(false);
    expect(access.groups).toEqual([
      { id: 10, name: 'Wood', introduction: expect.objectContaining({ isGranted: true, isRetrainingDue: false }) },
      { id: 11, name: 'Empty', introduction: null },
    ]);
    const [drill, saw, loose] = access.resources;
    expect(drill).toMatchObject({ groupIds: [10], introduction: null, groupIntroductions: [{ groupId: 10 }] });
    expect(saw.introduction).toMatchObject({ isGranted: false });
    // An introduction without history gives no access.
    expect(loose).toMatchObject({ groupIds: [], introduction: null, groupIntroductions: [] });
  });

  it('is due only when no introduction with a rule is fresh, and blocks only when every path blocks', async () => {
    const { service } = setup({
      resources: [
        resourceOf(1, 'Only group, due'),
        resourceOf(2, 'Fresh own path', maxAge(100)),
        resourceOf(3, 'Due, not blocking', maxAge(10, false)),
        resourceOf(4, 'Due, other path without rule'),
        resourceOf(5, 'Revoked', maxAge(1)),
      ],
      groups: [groupOf(10, 'Lasers', [1, 2, 4], maxAge(30))],
      introductions: [
        introduction({ resourceGroupId: 10 }, 60),
        introduction({ resourceId: 2 }, 60),
        introduction({ resourceId: 3 }, 60),
        introduction({ resourceId: 4 }, 60),
        introduction({ resourceId: 5 }, 60, IntroductionHistoryAction.REVOKE),
      ],
    });

    const { groups, resources } = await service.getAccess(5, viewer);

    expect(groups[0].introduction).toMatchObject({ isRetrainingDue: true });
    expect(resources.map(({ isRetrainingDue, isBlocked }) => [isRetrainingDue, isBlocked])).toEqual([
      [true, true],
      [false, false],
      [true, false],
      // The path without a rule keeps the user in, as `canControl` does.
      [true, false],
      [false, false],
    ]);
  });

  it('counts the last use of any group resource against the inactivity rule of the group', async () => {
    const policy = { retrainingMaxAgeDays: null, retrainingMaxInactivityDays: 30, retrainingBlocksAccess: true };
    const snapshot = {
      resources: [resourceOf(1, 'A'), resourceOf(2, 'B')],
      groups: [groupOf(10, 'G', [1, 2], policy)],
      introductions: [introduction({ resourceGroupId: 10 }, 90)],
    };

    const unused = await setup(snapshot).service.getAccess(5, viewer);
    const used = await setup({ ...snapshot, lastUsedAt: new Map([[2, daysAgo(3)]]) }).service.getAccess(5, viewer);

    expect(unused.resources[0].isBlocked).toBe(true);
    expect(used.resources[0].isRetrainingDue).toBe(false);
  });

  it('names introducers and maintainers, directly or through a group, and does not block them', async () => {
    const { service } = setup({
      resources: [resourceOf(1, 'A', maxAge(1)), resourceOf(2, 'B', maxAge(1))],
      groups: [groupOf(10, 'G', [2])],
      introductions: [introduction({ resourceId: 1 }, 9), introduction({ resourceId: 2 }, 9)],
      grants: [
        { type: ResourceIntroducerType.INTRODUCER, resourceId: 1, resourceGroupId: null },
        { type: ResourceIntroducerType.MAINTAINER, resourceId: null, resourceGroupId: 10 },
      ],
    });

    const { resources } = await service.getAccess(5, viewer);

    expect(resources[0]).toMatchObject({ isIntroducer: true, isMaintainer: false, isBlocked: false });
    expect(resources[1]).toMatchObject({ isIntroducer: false, isMaintainer: true, isBlocked: false });
  });

  it('tells that the user may use everything and is never blocked then', async () => {
    const { service } = setup(
      { resources: [resourceOf(1, 'A', maxAge(1))], introductions: [introduction({ resourceId: 1 }, 9)] },
      undefined,
      ['resources.update'],
    );

    const access = await service.getAccess(5, viewer);

    expect(access.mayUseEveryResource).toBe(true);
    expect(access.resources[0]).toMatchObject({ isRetrainingDue: true, isBlocked: false });
  });

  it('keeps a hidden group out, but not its resources and introductions', async () => {
    const { service, introductions } = setup(
      {
        resources: [resourceOf(1, 'Secret saw')],
        groups: [groupOf(10, 'Hidden', [1])],
        introductions: [introduction({ resourceGroupId: 10 }, 5)],
      },
      [],
    );
    introductions.listForUser.mockResolvedValue([
      { resource: null, resourceGroup: { id: 10, name: 'Hidden', resources: [] } } as never,
    ]);

    const access = await service.getAccess(5, viewer);

    expect(access.groups).toEqual([]);
    expect(access.resources[0]).toMatchObject({
      groupIds: [],
      groupIntroductions: [{ groupId: null, isGranted: true }],
    });
    expect(JSON.stringify(access)).not.toContain('Hidden');
    await expect(service.getIntroductions(5, viewer)).resolves.toEqual([]);
  });

  it('says for which of the user’s introductions retraining is due', async () => {
    const due = introduction({ resourceId: 1 }, 9);
    const noRuleOne = introduction({ resourceId: 2 }, 9);
    const revoked = introduction({ resourceId: 3 }, 9, IntroductionHistoryAction.REVOKE);
    const { service, introductions } = setup({
      resources: [resourceOf(1, 'A', maxAge(1)), resourceOf(2, 'B'), resourceOf(3, 'C', maxAge(1))],
      introductions: [due, noRuleOne, revoked],
    });
    introductions.listForUser.mockResolvedValue(
      [due, noRuleOne, revoked].map(({ id }) => ({ id, resource: null, resourceGroup: null }) as never),
    );

    const listed = await service.getIntroductions(5, viewer);

    expect(listed.map(({ id, isRetrainingDue }) => [id, isRetrainingDue])).toEqual([
      [due.id, true],
      [noRuleOne.id, false],
      [revoked.id, false],
    ]);
  });
});
