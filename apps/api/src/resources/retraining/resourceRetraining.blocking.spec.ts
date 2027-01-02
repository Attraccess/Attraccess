import { DAY_MS } from './resourceRetraining.service';
import {
  PATH_STATES,
  PathState,
  RESOURCE_ID,
  Role,
  TRAINED_AT,
  USER_ID,
  retrainingWorld,
} from './retraining-access.test-fixture';

const user = { id: USER_ID } as never;
const status = (resource: PathState, ...groups: PathState[]) =>
  retrainingWorld({ resource, groups }).retraining.getResourceRetrainingStatus(RESOURCE_ID, USER_ID);

const matrix = PATH_STATES.flatMap((resource) => PATH_STATES.map((group): [PathState, PathState] => [resource, group]));
const introduced = matrix.filter(([resource, group]) => resource !== 'none' || group !== 'none');

describe('when a retraining status says "blocked"', () => {
  it.each<[PathState, PathState]>([
    ['dueBlocking', 'noRule'],
    ['noRule', 'dueBlocking'],
    ['dueBlocking', 'noRuleButBlockingFlag'],
    ['noRuleButBlockingFlag', 'dueBlocking'],
    ['dueBlocking', 'dueNonBlocking'],
    ['dueNonBlocking', 'dueBlocking'],
  ])('is due but not blocked with resource %s and group %s', async (resource, group) => {
    expect(await status(resource, group)).toMatchObject({ isDue: true, blocksAccess: false });
  });

  it.each<[PathState, PathState[]]>([
    ['dueBlocking', []],
    ['none', ['dueBlocking']],
    ['dueBlocking', ['dueBlocking', 'dueBlocking']],
  ])('is blocked when every path blocks (resource %s, groups %j)', async (resource, groups) => {
    expect(await status(resource, ...groups)).toMatchObject({ isDue: true, blocksAccess: true });
  });

  it('is not blocked with one blocked and one open group', async () => {
    expect(await status('none', 'dueBlocking', 'dueNonBlocking')).toMatchObject({ isDue: true, blocksAccess: false });
  });

  it.each(introduced)('agrees with the access rules for resource %s and group %s', async (resource, group) => {
    const { retraining, rules } = retrainingWorld({ resource, groups: [group] });
    const { blocksAccess } = await retraining.getResourceRetrainingStatus(RESOURCE_ID, USER_ID);
    expect(blocksAccess).toBe(!(await rules.canControl(RESOURCE_ID, user, false)));
  });

  it.each(matrix)('reports due date and reason for resource %s and group %s', async (resource, group) => {
    const paths = [
      { state: resource, reason: 'age', days: 2 },
      { state: group, reason: 'inactivity', days: 1 },
    ];
    const ruled = paths
      .filter(({ state }) => state !== 'none' && !state.startsWith('noRule'))
      .map(({ state, reason, days }) => ({
        reason,
        isDue: state.startsWith('due'),
        dueAt: new Date(TRAINED_AT.getTime() + (state.startsWith('due') ? days : 100_000) * DAY_MS),
      }))
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

    expect(await status(resource, group)).toMatchObject({
      hasIntroduction: resource !== 'none' || group !== 'none',
      applies: ruled.length > 0,
      isDue: ruled.length > 0 && ruled.every((path) => path.isDue),
      dueAt: ruled[0]?.dueAt ?? null,
      reason: ruled[0]?.reason ?? null,
    });
  });
});

describe('when the retraining e-mail says "blocked"', () => {
  const resourceIntroduction = { resourceId: RESOURCE_ID };

  it.each<[PathState, boolean]>([
    ['none', true],
    ['dueBlocking', true],
    ['noRule', false],
    ['dueNonBlocking', false],
    ['freshBlocking', false],
  ])('for a resource introduction next to a %s group path: %s', async (group, blocksAccess) => {
    const world = retrainingWorld({ resource: 'dueBlocking', groups: [group] });
    expect(await world.emailFor(resourceIntroduction)).toMatchObject({ blocksAccess });
  });

  it.each<[string, { role?: Role; permissions?: string[] }]>([
    ['an introducer', { role: 'introducer' }],
    ['a maintainer', { role: 'maintainer' }],
    ['a group role holder', { role: 'groupRole' }],
    ['a resource manager', { permissions: ['resources.update'] }],
  ])('not to %s', async (_who, roles) => {
    const world = retrainingWorld({ resource: 'dueBlocking', ...roles });
    expect(await world.emailFor(resourceIntroduction)).toMatchObject({ blocksAccess: false });
  });

  // Guards the role checks the service repeats against drifting from the access rules.
  const receivers = (['none', 'introducer', 'maintainer', 'groupRole'] as const).flatMap((role) =>
    [[], ['resources.update']].flatMap((permissions) =>
      PATH_STATES.map((group): [PathState, Role, string[]] => [group, role, permissions]),
    ),
  );
  it.each(receivers)('agrees with the access rules (group %s, role %s, %j)', async (group, role, permissions) => {
    const world = retrainingWorld({ resource: 'dueBlocking', groups: [group], role, permissions });
    const canControl = await world.rules.canControl(RESOURCE_ID, user, permissions.includes('resources.update'));
    expect(await world.emailFor(resourceIntroduction)).toMatchObject({ blocksAccess: !canControl });
  });

  it('keeps the rule of the group for a group introduction, whatever else lets the user in', async () => {
    const world = retrainingWorld({
      resource: 'noRule',
      groups: ['dueBlocking'],
      role: 'maintainer',
      permissions: ['resources.update'],
    });
    expect(await world.emailFor({ resourceId: null, resourceGroupId: 2 })).toMatchObject({ blocksAccess: true });
    expect(world.rbac.getEffectivePermissions).not.toHaveBeenCalled();
    expect(world.introducers.canMaintain).not.toHaveBeenCalled();
  });

  it('does not say so for a group introduction whose rule does not block', async () => {
    const world = retrainingWorld({ resource: 'none', groups: ['dueNonBlocking'] });
    expect(await world.emailFor({ resourceId: null, resourceGroupId: 2 })).toMatchObject({ blocksAccess: false });
  });

  it('judges the other paths at the time the job started', async () => {
    const world = retrainingWorld({ resource: 'dueBlocking', groups: ['dueBlocking'], groupDueDays: 4 });
    const at = (days: number) => new Date(TRAINED_AT.getTime() + days * DAY_MS);
    expect(await world.emailFor(resourceIntroduction, at(3))).toMatchObject({ blocksAccess: false });
  });

  it('looks up no roles when the introduction itself does not block', async () => {
    const world = retrainingWorld({ resource: 'dueNonBlocking' });
    expect(await world.emailFor(resourceIntroduction)).toMatchObject({ blocksAccess: false });
    expect(world.rbac.getEffectivePermissions).not.toHaveBeenCalled();
    expect(world.introducers.canMaintain).not.toHaveBeenCalled();
  });
});
