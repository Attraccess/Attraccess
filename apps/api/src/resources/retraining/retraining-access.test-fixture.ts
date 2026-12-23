import { EventEmitter2 } from '@nestjs/event-emitter';
import { IntroductionHistoryAction } from '@attraccess/application-models';
import { ResourceRetrainingService } from './resourceRetraining.service';
import { UsageAccessCache } from '../usage/authorization/usage-access-cache';
import { UsageAccessRules } from '../usage/authorization/usage-access-rules';

export const RESOURCE_ID = 1;
export const USER_ID = 7;
export const TRAINED_AT = new Date('2020-01-01T00:00:00.000Z');

/** How one way into the resource (the introduction to the resource itself, or to one of its groups) stands. */
export const PATH_STATES = [
  'none',
  'noRule',
  'noRuleButBlockingFlag',
  'freshBlocking',
  'freshNonBlocking',
  'dueBlocking',
  'dueNonBlocking',
] as const;
export type PathState = (typeof PATH_STATES)[number];

export type Role = 'none' | 'introducer' | 'maintainer' | 'groupRole';

export interface World {
  resource: PathState;
  groups?: PathState[];
  role?: Role;
  permissions?: string[];
  /** Days after the training at which a due group path becomes due. */
  groupDueDays?: number;
}

/** The resource is retrained by age and its groups by inactivity, so the two report different reasons and dates. */
function policy(state: PathState, trigger: 'age' | 'inactivity', dueDays: number) {
  const days = state.startsWith('noRule') ? null : state.startsWith('due') ? dueDays : 100_000;
  return {
    retrainingMaxAgeDays: trigger === 'age' ? days : null,
    retrainingMaxInactivityDays: trigger === 'inactivity' ? days : null,
    retrainingBlocksAccess: state === 'dueBlocking' || state === 'freshBlocking' || state === 'noRuleButBlockingFlag',
  };
}

/** The real retraining service, access rules and access cache over fakes of the data they read. */
export function retrainingWorld({ resource, groups = [], role = 'none', permissions = [], groupDueDays = 1 }: World) {
  const groupIds = groups.map((_, index) => index + 2);
  const groupState = (groupId: number) => groups[groupId - 2];
  const introduction = (id: number) => ({ id, receiverUserId: USER_ID, createdAt: TRAINED_AT });

  const introductionStore = {
    findOfUser: jest.fn(async (resourceId: number, userId: number) =>
      resource === 'none' || resourceId !== RESOURCE_ID || userId !== USER_ID ? null : introduction(1),
    ),
    findOfGroupUser: jest.fn(async (groupId: number) =>
      groupState(groupId) === 'none' ? null : introduction(10 + groupId),
    ),
    lastHistoryItem: jest.fn(async () => ({ action: IntroductionHistoryAction.GRANT })),
    latestGrant: jest.fn(async () => ({ createdAt: TRAINED_AT })),
    markRetrainingRequiredAudited: jest.fn(),
    markRetrainingNotified: jest.fn(),
  };
  const retrainingStore = {
    findResourceTarget: jest.fn(async () => ({ id: RESOURCE_ID, name: 'Lathe', ...policy(resource, 'age', 2) })),
    findGroupTarget: jest.fn(async (groupId: number) => ({
      id: groupId,
      name: 'Wood shop',
      ...policy(groupState(groupId), 'inactivity', groupDueDays),
    })),
    lastResourceUseAt: jest.fn(async () => null),
    lastGroupUseAt: jest.fn(async () => null),
  };
  const groupsService = { getGroupsOfResource: jest.fn(async () => groupIds.map((id) => ({ id }))) };
  const introducers = {
    canMaintain: jest.fn(
      async (resourceId: number, userId: number, includeGroups: boolean) =>
        resourceId === RESOURCE_ID &&
        userId === USER_ID &&
        (role === 'introducer' || role === 'maintainer' || (role === 'groupRole' && includeGroups)),
    ),
  };
  const rbac = {
    getEffectivePermissions: jest.fn(async (userId: number) => new Set(userId === USER_ID ? permissions : [])),
  };
  const email = { sendUserRetrainingEmail: jest.fn() };

  const retraining = new ResourceRetrainingService(
    retrainingStore as never,
    introductionStore as never,
    groupsService as never,
    email as never,
    { record: jest.fn() } as never,
    introducers as never,
    rbac as never,
  );
  const rules = new UsageAccessRules(
    { hasValidIntroduction: async () => resource !== 'none' } as never,
    introducers as never,
    groupsService as never,
    {
      hasValidIntroduction: async ({ groupId }: { groupId: number }) => groupState(groupId) !== 'none',
    } as never,
    retraining,
  );
  const cache = new UsageAccessCache(
    rules,
    retraining,
    { authorizationCacheRequestsTotal: { inc: jest.fn() }, authorizationCacheSize: { set: jest.fn() } } as never,
    rbac as never,
    new EventEmitter2(),
    null,
  );

  /** Runs the nightly job's step for one of the user's introductions and returns what the e-mail was told. */
  const emailFor = async (
    target: { resourceId: number } | { resourceId: null; resourceGroupId: number },
    now = new Date(),
  ) => {
    const introduction = {
      id: 1,
      ...target,
      receiverUserId: USER_ID,
      receiver: { id: USER_ID, username: 'u', email: 'user@example.com', locale: 'en' },
      retrainingNotifiedAt: null,
      retrainingRequiredAuditedAt: new Date(),
    };
    await retraining['notifyIfDue'](introduction as never, now);
    return email.sendUserRetrainingEmail.mock.calls[0]?.[2] as { blocksAccess: boolean } | undefined;
  };

  return { retraining, rules, cache, introducers, rbac, emailFor };
}
