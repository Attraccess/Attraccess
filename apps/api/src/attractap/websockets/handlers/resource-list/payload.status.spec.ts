/* eslint-disable @typescript-eslint/no-explicit-any */
import { ResourceHealthStatus } from '@attraccess/application-models';
import { registerResourceListServiceFixture } from './service.test-fixture';

/** The reader's resource status follows the one rule of the web badges and the SCADA feed. */
describe('resource list payload: status', () => {
  const fixture = registerResourceListServiceFixture();

  const user = { username: 'robin', firstName: 'Robin', lastName: null };
  const session = (userId: number) => ({ id: 90 + userId, userId, user, startTime: new Date('2026-12-04T10:00:00Z') });
  const unhealthy = { identifier: 'gas-supply', reason: 'no gas', status: ResourceHealthStatus.UNHEALTHY };

  interface Facts {
    maintenance?: boolean;
    unhealthy?: boolean;
    sessionUserIds?: number[];
  }

  async function listed(facts: Facts, verifiedUserId?: number) {
    fixture.attractapService.findReaderById.mockResolvedValue(
      fixture.createReaderFixture({
        resources: [{ id: 10, name: 'MIG welder', type: 'machine', maxParallelSessions: 4 }],
      }),
    );
    fixture.resourceMaintenanceService.getActiveMaintenanceResourceIds.mockResolvedValue(
      new Set(facts.maintenance ? [10] : []),
    );
    fixture.resourceHealthService.listForResources.mockResolvedValue(
      new Map([[10, facts.unhealthy ? [unhealthy] : []]]),
    );
    fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
      new Map([[10, (facts.sessionUserIds ?? []).map(session)]]),
    );
    const socket = fixture.createMockSocket(verifiedUserId ? { state: { verifiedUserId } } : {});
    await fixture.service.sendResourceListToSocket(socket);
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload.resources[0] as any;
  }

  it.each([
    ['free', {}],
    ['in_use', { sessionUserIds: [5] }],
    ['out_of_order', { unhealthy: true }],
    ['maintenance', { maintenance: true }],
    ['maintenance', { maintenance: true, unhealthy: true, sessionUserIds: [5] }],
    ['out_of_order', { unhealthy: true, sessionUserIds: [5] }],
  ] as const)('sends %s for %j', async (status, facts: Facts) => {
    expect((await listed(facts)).status).toBe(status);
  });

  it('keeps the fields older firmware reads, unchanged', async () => {
    expect(await listed({ maintenance: true, unhealthy: true, sessionUserIds: [5] })).toMatchObject({
      status: 'maintenance',
      isUnderMaintenance: true,
      isHealthy: false,
      healthReason: expect.stringContaining('gas-supply'),
      activeSessionCount: 1,
      activeUsageSession: expect.objectContaining({ id: 95 }),
    });
  });

  it('gives a signed-in card holder the same status as everybody else', async () => {
    const anonymous = await listed({ unhealthy: true, sessionUserIds: [5] });
    const ownSession = await listed({ unhealthy: true, sessionUserIds: [5] }, 5);
    expect(ownSession.ownUsageSession).not.toBeNull();
    expect(ownSession.status).toBe(anonymous.status);
    expect(ownSession.status).toBe('out_of_order');
  });
});
