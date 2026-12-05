import { ResourceNotFoundException } from '@attraccess/plugins-backend-sdk';
import type { AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import type { ResourceActivityAccess } from '../usage/authorization/resource-activity-visibility.service';
import { ResourceStatusService } from './resource-status.service';

const VIEWER = { id: 7 } as AuthenticatedUser;

interface Scenario {
  healthy?: boolean;
  /** Only running maintenance: the service asks `hasActiveMaintenance`, never the upcoming list. */
  activeMaintenance?: boolean;
  sessionUserIds?: number[];
  maxParallelSessions?: number;
  access?: ResourceActivityAccess;
}

function setup({
  healthy = true,
  activeMaintenance = false,
  sessionUserIds = [],
  maxParallelSessions = 1,
  access = 'full',
}: Scenario = {}) {
  const health = {
    resourceExists: jest.fn(async () => true),
    isResourceUnhealthy: jest.fn(async () => !healthy),
  };
  const maintenance = { hasActiveMaintenance: jest.fn(async () => activeMaintenance) };
  const usages = sessionUserIds.map((userId, index) => ({ id: index + 1, userId }));
  const usage = {
    getActiveSessionOverview: jest.fn(async () => ({
      usage: usages[0] ?? null,
      usages,
      activeSessionCount: usages.length,
      maxParallelSessions,
      isFull: usages.length >= maxParallelSessions,
    })),
  };
  const visibility = {
    resolve: jest.fn(async () => access),
    // Like the real rule for what these tests need: own sessions always, others only with activity access.
    viewUsage: jest.fn((session: { userId: number }, viewerAccess: ResourceActivityAccess, viewerId: number) =>
      session.userId === viewerId || viewerAccess !== 'none' ? session : null,
    ),
  };
  const service = new ResourceStatusService(health as never, maintenance as never, usage as never, visibility as never);
  return { service, health, maintenance, visibility };
}

describe('ResourceStatusService', () => {
  it.each([
    ['free', {}, { status: 'free', activeSessionCount: 0 }],
    ['in_use', { sessionUserIds: [3] }, { status: 'in_use', activeSessionCount: 1 }],
    ['out_of_order', { healthy: false }, { status: 'out_of_order', activeSessionCount: 0 }],
    ['maintenance', { activeMaintenance: true }, { status: 'maintenance', activeSessionCount: 0 }],
  ] as const)('reports %s with full access', async (_name, scenario: Scenario, expected) => {
    const { service } = setup(scenario);
    await expect(service.getStatus(VIEWER, 4)).resolves.toEqual({ resourceId: 4, maxParallelSessions: 1, ...expected });
  });

  it('ranks maintenance over an unhealthy resource in use', async () => {
    const { service } = setup({ activeMaintenance: true, healthy: false, sessionUserIds: [3] });
    await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: 'maintenance', activeSessionCount: 1 });
  });

  it('ranks out of order over a running session', async () => {
    const { service } = setup({ healthy: false, sessionUserIds: [3] });
    await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: 'out_of_order' });
  });

  it('counts only running maintenance, so upcoming maintenance leaves the resource free', async () => {
    const { service, maintenance } = setup({ activeMaintenance: false });
    await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: 'free' });
    expect(maintenance.hasActiveMaintenance).toHaveBeenCalledWith(4);
  });

  it('passes the capacity through for shared machines', async () => {
    const { service } = setup({ sessionUserIds: [3, 5], maxParallelSessions: 4 });
    await expect(service.getStatus(VIEWER, 4)).resolves.toEqual({
      resourceId: 4,
      status: 'in_use',
      activeSessionCount: 2,
      maxParallelSessions: 4,
    });
  });

  it('answers 404 for an unknown resource', async () => {
    const { service, health, visibility } = setup();
    health.resourceExists.mockResolvedValue(false);
    await expect(service.getStatus(VIEWER, 999)).rejects.toBeInstanceOf(ResourceNotFoundException);
    expect(visibility.resolve).not.toHaveBeenCalled();
  });

  it('shows counts to viewers with anonymous access', async () => {
    const { service } = setup({ access: 'anonymous', sessionUserIds: [3] });
    await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: 'in_use', activeSessionCount: 1 });
  });

  describe('viewers who may not see activity', () => {
    it('hides whether somebody else uses the resource', async () => {
      const { service } = setup({ access: 'none', sessionUserIds: [3] });
      await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: null, activeSessionCount: null });
    });

    it('hides a free resource too, so free and in use look alike', async () => {
      const { service } = setup({ access: 'none' });
      await expect(service.getStatus(VIEWER, 4)).resolves.toMatchObject({ status: null, activeSessionCount: null });
    });

    it('still reports out of order and maintenance, without counts', async () => {
      await expect(
        setup({ access: 'none', healthy: false, sessionUserIds: [3] }).service.getStatus(VIEWER, 4),
      ).resolves.toMatchObject({ status: 'out_of_order', activeSessionCount: null });
      await expect(
        setup({ access: 'none', activeMaintenance: true }).service.getStatus(VIEWER, 4),
      ).resolves.toMatchObject({ status: 'maintenance', activeSessionCount: null });
    });

    it('reports in use while their own session runs, without the count', async () => {
      const { service } = setup({ access: 'none', sessionUserIds: [3, VIEWER.id], maxParallelSessions: 3 });
      await expect(service.getStatus(VIEWER, 4)).resolves.toEqual({
        resourceId: 4,
        status: 'in_use',
        activeSessionCount: null,
        maxParallelSessions: 3,
      });
    });
  });
});
