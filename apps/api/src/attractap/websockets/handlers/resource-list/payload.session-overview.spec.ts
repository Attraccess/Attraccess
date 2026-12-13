import { MAX_MESSAGE_BYTES } from '../../../security/session-framing';
import { registerResourceListServiceFixture } from './service.test-fixture';

/** ATT-1569: the card holder's sessions on machines elsewhere, and the sessions they may manage at this reader. */
describe('resource list payload: session overview', () => {
  const fixture = registerResourceListServiceFixture();
  const now = new Date('2026-06-04T12:00:00.000Z');
  const minutes = (n: number) => new Date(now.getTime() + n * 60_000);
  const ME = 1;
  const user = { username: 'active-user', firstName: 'Ada', lastName: 'Active' };

  beforeEach(() => {
    jest.setSystemTime(now);
    fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
  });

  function running(id: number, resourceId: number, fields: Record<string, unknown> = {}) {
    return {
      id,
      userId: ME,
      user,
      resourceId,
      resource: { id: resourceId, name: `Machine ${resourceId}`, askMaintenanceCheckOnSessionEnd: false },
      startTime: minutes(-108),
      ...fields,
    };
  }
  const capable = (state: Record<string, unknown> = {}) =>
    fixture.createMockSocket({ state: { verifiedUserId: ME, sessionOverview: true, ...state } });
  const payloads = (socket: { sendMessage: jest.Mock }) =>
    socket.sendMessage.mock.calls.map(([event]) => event.data.payload);
  async function payloadFor(socket = capable()) {
    await fixture.service.sendResourceListToSocket(socket);
    return payloads(socket)[0];
  }

  describe('sessions elsewhere', () => {
    it('lists the own sessions on machines that are not attached, soonest automatic stop first', async () => {
      fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue([
        running(1, 10),
        running(2, 20),
        running(3, 30, { autoEndAt: minutes(90), maxAutoEndAt: null }),
        running(4, 40, { autoEndAt: minutes(11), maxAutoEndAt: minutes(11) }),
      ]);

      const { sessionsElsewhere } = await payloadFor();

      expect(fixture.resourceUsageService.getActiveSessionsOfUser).toHaveBeenCalledWith(ME);
      expect(sessionsElsewhere.total).toBe(3);
      expect(sessionsElsewhere.sessions.map((session: { id: number }) => session.id)).toEqual([4, 3, 2]);
      expect(sessionsElsewhere.sessions[0]).toMatchObject({
        resourceId: 40,
        resourceName: 'Machine 40',
        runningSeconds: 108 * 60,
        autoEndInSeconds: 11 * 60,
        askMaintenanceCheckOnEnd: false,
      });
      expect(sessionsElsewhere.sessions[2]).not.toHaveProperty('autoEndInSeconds');
    });

    it('sends at most ten and how many there are', async () => {
      fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue(
        Array.from({ length: 13 }, (_, index) => running(index + 1, 100 + index)),
      );

      const { sessionsElsewhere } = await payloadFor();

      expect(sessionsElsewhere.sessions).toHaveLength(10);
      expect(sessionsElsewhere.total).toBe(13);
    });

    it('asks "Is the machine OK?" by the rule attached machines follow', async () => {
      const asks = { askMaintenanceCheckOnSessionEnd: true };
      fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue([
        running(1, 20, { resource: { id: 20, name: 'Asks', ...asks } }),
        running(2, 30, { resource: { id: 30, name: 'Maintained by me', ...asks } }),
        running(3, 40, { resource: { id: 40, name: 'Hidden from me', ...asks } }),
      ]);
      fixture.resourceMaintenanceService.getMaintenanceManagedResourceIds.mockResolvedValue(new Set([30]));
      fixture.listVisibility.filterVisible.mockImplementation(async (_viewer, ids: number[]) =>
        ids.filter((id) => id !== 40),
      );

      const { sessionsElsewhere } = await payloadFor();

      expect(
        sessionsElsewhere.sessions.map(
          (session: { askMaintenanceCheckOnEnd: boolean }) => session.askMaintenanceCheckOnEnd,
        ),
      ).toEqual([true, false, false]);
    });

    it.each([
      ['a reader that did not announce the capability', { sessionOverview: undefined }],
      ['a reader nobody is signed in at', { verifiedUserId: null }],
    ])('sends and reads nothing for %s', async (_name, state) => {
      expect(await payloadFor(capable(state))).not.toHaveProperty('sessionsElsewhere');
      expect(fixture.resourceUsageService.getActiveSessionsOfUser).not.toHaveBeenCalled();
    });
  });

  describe('when a session elsewhere changes', () => {
    const changed = (socket: unknown, resourceId: number) =>
      fixture.service.sendResourceListToSocket(socket as never, { resourceIds: new Set([resourceId]) });

    it('tells the reader its owner is signed in at when it starts, and again when it ends', async () => {
      const socket = capable();
      await fixture.service.sendResourceListToSocket(socket);

      fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue([running(1, 20)]);
      await changed(socket, 20);
      fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue([]);
      await changed(socket, 20);

      expect(payloads(socket).map((payload) => payload.sessionsElsewhere.total)).toEqual([0, 1, 0]);
    });

    it('tells nobody else', async () => {
      fixture.resourceUsageService.getActiveSessionsOfUser.mockImplementation(async (userId: number) =>
        userId === ME ? [running(1, 20)] : [],
      );
      const others = [
        capable({ verifiedUserId: 2 }),
        capable({ verifiedUserId: null }),
        capable({ sessionOverview: false }),
        // Remembered for the person signed in before.
        capable({ verifiedUserId: 3, sessionsElsewhereOn: { userId: ME, resourceIds: [20] } }),
      ];

      for (const socket of others) await changed(socket, 20);
      await changed(capable(), 21);

      for (const socket of others) expect(socket.sendMessage).not.toHaveBeenCalled();
    });
  });

  describe('sessions the card holder may manage', () => {
    const shared = { id: 10, name: 'Bench', type: 'machine', maxParallelSessions: 3 };
    const other = (id: number, fields: Record<string, unknown> = {}) => running(id, 10, { userId: 5 + id, ...fields });
    async function row(sessions: unknown[], resource: Record<string, unknown> = shared, socket = capable()) {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture({ resources: [resource] }));
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(new Map([[10, sessions]]));
      return (await payloadFor(socket)).resources[0];
    }
    const managed = (resource: { activeUsageSessions: { id: number; canManage?: boolean }[] }) =>
      resource.activeUsageSessions.filter((session) => session.canManage).map((session) => session.id);

    it('marks every session but their own for somebody who maintains the machine', async () => {
      fixture.resourceIntroducersService.canMaintain.mockResolvedValue(true);

      const resource = await row([other(1), running(2, 10), other(3)]);

      expect(managed(resource)).toEqual([1, 3]);
      expect(resource).toMatchObject({ canManageSessions: true, canEndOtherSessions: true });
    });

    it('marks only the supervised session for its supervisor', async () => {
      const resource = await row([other(1), other(2, { supervisorUserId: ME })]);

      expect(managed(resource)).toEqual([2]);
      // Older firmware offers to end every session by this flag, so it stays what it was.
      expect(resource).toMatchObject({ canManageSessions: false, canEndOtherSessions: false });
    });

    it('marks nothing for everybody else', async () => {
      expect(managed(await row([other(1), other(2, { supervisorUserId: 9 })]))).toEqual([]);
    });

    it('keeps the entry of a shared machine for a maintainer while nobody uses it', async () => {
      fixture.resourceIntroducersService.canMaintain.mockResolvedValue(true);

      expect(await row([])).toMatchObject({ canManageSessions: true, canEndOtherSessions: false });
    });

    it('asks for no rights on an idle machine for one person', async () => {
      await row([], { ...shared, maxParallelSessions: 1 });

      expect(fixture.resourceIntroducersService.canMaintain).not.toHaveBeenCalled();
    });

    it('leaves the list of other readers as it was', async () => {
      fixture.resourceIntroducersService.canMaintain.mockResolvedValue(true);

      const resource = await row([other(1)], shared, capable({ sessionOverview: false }));

      expect(managed(resource)).toEqual([]);
      expect(resource).not.toHaveProperty('canManageSessions');
      expect(resource.canEndOtherSessions).toBe(true);
    });
  });

  it('fits one frame of the connection with ten full machines, and still says how many sessions run', async () => {
    const name = 'Maximiliane-Charlotte-von-Hohenz';
    const person = { username: name, firstName: name, lastName: name };
    const machines = Array.from({ length: 10 }, (_, index) => ({
      id: 10 + index,
      name: `Machine ${index}`,
      type: 'machine',
      maxParallelSessions: 20,
    }));
    const stops = { autoEndAt: minutes(300), maxAutoEndAt: minutes(600) };
    fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture({ resources: machines }));
    fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
      new Map(
        machines.map(({ id }) => [
          id,
          Array.from({ length: 16 }, (_, index) =>
            running(id * 100 + index, id, { userId: index === 9 ? ME : 50 + index, user: person, ...stops }),
          ),
        ]),
      ),
    );
    fixture.resourceUsageService.getActiveSessionsOfUser.mockResolvedValue(
      Array.from({ length: 10 }, (_, index) => running(9000 + index, 500 + index, stops)),
    );
    fixture.resourceIntroducersService.canMaintain.mockResolvedValue(true);

    const payload = await payloadFor();

    expect(Buffer.byteLength(JSON.stringify(payload))).toBeLessThan(MAX_MESSAGE_BYTES - 1000);
    expect(payload.sessionsElsewhere.sessions).toHaveLength(10);
    for (const resource of payload.resources) {
      expect(resource.activeSessionCount).toBe(16);
      expect(resource.activeUsageSessions).toHaveLength(8);
      expect(resource.activeUsageSessions[0].id).toBe(resource.ownUsageSession.id);
    }
  });
});
