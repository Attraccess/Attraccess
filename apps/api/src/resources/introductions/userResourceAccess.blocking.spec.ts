import {
  IntroductionHistoryAction,
  ResourceIntroducerType,
  type UserAccessSnapshot,
} from '@attraccess/application-models';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import {
  PATH_STATES,
  type PathState,
  RESOURCE_ID,
  type Role,
  TRAINED_AT,
  USER_ID,
  retrainingWorld,
} from '../retraining/retraining-access.test-fixture';
import { UserResourceAccessService } from './userResourceAccess.service';

const GROUP_ID = 2;
const GRANTS: Record<Role, UserAccessSnapshot['grants']> = {
  none: [],
  introducer: [{ type: ResourceIntroducerType.INTRODUCER, resourceId: RESOURCE_ID, resourceGroupId: null }],
  maintainer: [{ type: ResourceIntroducerType.MAINTAINER, resourceId: RESOURCE_ID, resourceGroupId: null }],
  groupRole: [{ type: ResourceIntroducerType.INTRODUCER, resourceId: null, resourceGroupId: GROUP_ID }],
};
const ROLES = Object.keys(GRANTS) as Role[];
type World = ReturnType<typeof retrainingWorld>;

/** The data of the world as the overview reads it, with the retraining rules taken from the world itself. */
async function snapshotOf({ retraining }: World, resource: PathState, group: PathState, role: Role) {
  const introductionTo = (id: number, target: { resourceId: number | null; resourceGroupId: number | null }) => ({
    id,
    ...target,
    latest: { action: IntroductionHistoryAction.GRANT, createdAt: TRAINED_AT },
    trainedAt: TRAINED_AT,
  });
  const snapshot: UserAccessSnapshot = {
    resources: [await retraining['retrainingStore'].findResourceTarget(RESOURCE_ID)],
    groups: [{ ...(await retraining['retrainingStore'].findGroupTarget(GROUP_ID)), resourceIds: [RESOURCE_ID] }],
    introductions: [
      ...(resource === 'none' ? [] : [introductionTo(1, { resourceId: RESOURCE_ID, resourceGroupId: null })]),
      ...(group === 'none' ? [] : [introductionTo(12, { resourceId: null, resourceGroupId: GROUP_ID })]),
    ],
    lastUsedAt: new Map(),
    grants: GRANTS[role],
  };
  return snapshot;
}

async function overviewOf(world: World, snapshot: UserAccessSnapshot) {
  const service = new UserResourceAccessService(
    { load: async () => snapshot },
    null,
    world.retraining,
    { getMany: async () => [] } as never,
    { groupContext: async () => ({}) } as never,
    { ...world.rbac, userExists: async () => true } as never,
  );
  const { resources } = await service.getAccess(USER_ID, { id: 1 } as AuthenticatedUser);
  return { isBlocked: resources[0].isBlocked, isRetrainingDue: resources[0].isRetrainingDue };
}

const introduced = PATH_STATES.flatMap((resource) =>
  PATH_STATES.map((group): [PathState, PathState] => [resource, group]),
).filter(([resource, group]) => resource !== 'none' || group !== 'none');
const cases = introduced.flatMap(([resource, group]) =>
  ROLES.map((role): [PathState, PathState, Role] => [resource, group, role]),
);

// Guards the rules the overview repeats, without a query per resource, against drifting from the access check.
describe('what the resource access of a user says about retraining', () => {
  it.each(cases)('agrees with the access rules (resource %s, group %s, role %s)', async (resource, group, role) => {
    for (const permissions of [[], ['resources.update']]) {
      const world = retrainingWorld({ resource, groups: [group], role, permissions });
      const user = { id: USER_ID } as never;
      const canControl = await world.rules.canControl(RESOURCE_ID, user, permissions.includes('resources.update'));
      const { isDue } = await world.retraining.getResourceRetrainingStatus(RESOURCE_ID, USER_ID);

      const overview = await overviewOf(world, await snapshotOf(world, resource, group, role));

      expect({ permissions, ...overview }).toEqual({ permissions, isBlocked: !canControl, isRetrainingDue: isDue });
    }
  });
});
