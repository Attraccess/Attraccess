import { ResourceRetrainingController } from './resourceRetraining.controller';
import { PathState, RESOURCE_ID, USER_ID, World, retrainingWorld } from './retraining-access.test-fixture';

function setup(world: World, requestPermissions: string[] = world.permissions ?? []) {
  const { retraining, cache } = retrainingWorld(world);
  const usage = {
    canControllResource: jest.fn((resourceId: number, user: never) => cache.canControllResource(resourceId, user)),
  };
  const controller = new ResourceRetrainingController(retraining, usage as never);
  const user = { id: USER_ID, effectivePermissions: new Set(requestPermissions) };
  return { usage, user, getStatus: () => controller.getStatus(RESOURCE_ID, { user } as never) };
}

describe('ResourceRetrainingController status', () => {
  it.each<[string, Partial<World>]>([
    ['a resource manager', { permissions: ['resources.update'] }],
    ['an introducer', { role: 'introducer' }],
    ['a maintainer', { role: 'maintainer' }],
    ['a group role holder', { role: 'groupRole' }],
  ])('tells %s the training is due, not that they are blocked', async (_who, roles) => {
    const { getStatus } = setup({ resource: 'dueBlocking', ...roles });
    expect(await getStatus()).toMatchObject({ hasIntroduction: true, isDue: true, blocksAccess: false });
  });

  it('tells a plain user they are blocked', async () => {
    const { getStatus, usage, user } = setup({ resource: 'dueBlocking' });
    expect(await getStatus()).toMatchObject({ isDue: true, blocksAccess: true, reason: 'age' });
    // The whole request user, so that an API token's narrower permissions count.
    expect(usage.canControllResource).toHaveBeenCalledWith(RESOURCE_ID, user);
  });

  it('goes by the permissions of the request, not those of its owner', async () => {
    const { getStatus } = setup({ resource: 'dueBlocking', permissions: ['resources.update'] }, ['resources.read']);
    expect(await getStatus()).toMatchObject({ blocksAccess: true });
  });

  it.each<PathState>(['none', 'noRule', 'freshBlocking', 'dueNonBlocking'])(
    'does not ask for access when the status is not blocking (%s)',
    async (resource) => {
      const { getStatus, usage } = setup({ resource });
      expect(await getStatus()).toMatchObject({ blocksAccess: false });
      expect(usage.canControllResource).not.toHaveBeenCalled();
    },
  );
});
