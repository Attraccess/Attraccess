import { UsageResourceGate } from './usage-resource-gate';

describe('UsageResourceGate.machineManagerIds', () => {
  it('names holders of resources.update who can sign in, and introducers and maintainers, each person once', async () => {
    // 9 holds the permission too, but is disabled; whoever writes to the grant holders leaves disabled ones out.
    const rbac = {
      getActiveUserIdsWithPermission: jest.fn(async () => [1, 2]),
      getUserIdsWithPermission: jest.fn(async () => [1, 2, 9]),
    };
    const introducers = {
      getMany: jest.fn(async () => [
        { userId: 2, type: 'introducer' },
        { userId: 3, type: 'introducer' },
        { userId: 3, type: 'maintainer' },
        { userId: 4, type: 'maintainer' },
      ]),
    };
    const unused = {} as never;
    const gate = new UsageResourceGate(unused, unused, unused, introducers as never, rbac as never, unused);

    expect(await gate.machineManagerIds(7)).toEqual([1, 2, 3, 4]);

    expect(rbac.getActiveUserIdsWithPermission).toHaveBeenCalledWith('resources.update');
    // Without a type, so that both roles are read.
    expect(introducers.getMany.mock.calls).toEqual([[7]]);
  });
});
