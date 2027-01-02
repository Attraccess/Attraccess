/* eslint-disable @typescript-eslint/no-explicit-any */

import { registerResourceListServiceFixture } from './service.test-fixture';
import { LicenseError } from '../../../../license/license.service';
import { LICENSE_KEY_CHANGED_EVENT } from '../../../../settings/constants';
import { ResourceListService } from './resource-list.service';
import { processOffsetMinutes } from '../../reader-time-zone';
import { ResourceIntroducerType, SupervisionMode } from '@attraccess/application-models';
import { AttractapEvent, AttractapEventType } from '../../websocket.types';
import { MAX_READER_RESOURCES } from './payload';

describe('ResourceListService', () => {
  const fixture = registerResourceListServiceFixture();

  describe('sendResourceList', () => {
    it('resolves without calling findReaderById when no sockets match the reader id', async () => {
      fixture.websocketService.sockets.set('a', fixture.createMockSocket({ id: 'a', readerId: 1 }));
      fixture.websocketService.sockets.set('b', fixture.createMockSocket({ id: 'b', readerId: 2 }));

      const spy = jest.spyOn(fixture.service, 'sendResourceListToSocket').mockResolvedValue(undefined);

      await expect(fixture.service.sendResourceList(999)).resolves.toBeUndefined();

      expect(spy).not.toHaveBeenCalled();
      expect(fixture.attractapService.findReaderById).not.toHaveBeenCalled();
    });

    it('builds one resource list and sends it to each matching socket', async () => {
      const matchA = fixture.createMockSocket({ id: 'a', readerId: 42 });
      const matchB = fixture.createMockSocket({ id: 'b', readerId: 42 });
      const other = fixture.createMockSocket({ id: 'c', readerId: 7 });
      fixture.websocketService.sockets.set('a', matchA);
      fixture.websocketService.sockets.set('b', matchB);
      fixture.websocketService.sockets.set('c', other);

      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      await fixture.service.sendResourceList(42);

      expect(fixture.attractapService.findReaderById).toHaveBeenCalledTimes(1);
      expect(fixture.resourceIntroducersService.getManyForResources).toHaveBeenCalledTimes(1);
      expect(matchA.sendMessage).toHaveBeenCalledTimes(1);
      expect(matchB.sendMessage).toHaveBeenCalledTimes(1);
      expect(other.sendMessage).not.toHaveBeenCalled();
      expect(matchA.sendMessage.mock.calls[0][0]).not.toBe(matchB.sendMessage.mock.calls[0][0]);
      expect(matchA.sendMessage.mock.calls[0][0].data.payload).toBe(matchB.sendMessage.mock.calls[0][0].data.payload);
    });

    it('sends nothing to a BLE Bridge, which has no NFC and serves no resource', async () => {
      const bridge = fixture.createMockSocket({ id: 'b', readerId: 42, state: { nfc: false } });
      fixture.websocketService.sockets.set('b', bridge);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      await fixture.service.sendResourceList(42);
      await fixture.service.sendResourceListToSocket(bridge);

      expect(bridge.sendMessage).not.toHaveBeenCalled();
    });
  });

  describe('a license or module change', () => {
    it('sends every reader of this instance a new list, one per reader', async () => {
      expect(
        Reflect.getMetadata('EVENT_LISTENER_METADATA', ResourceListService.prototype.sendResourceListToAllLocalReaders),
      ).toEqual([expect.objectContaining({ event: LICENSE_KEY_CHANGED_EVENT })]);
      const sockets = [
        fixture.createMockSocket({ id: 'a', readerId: 42, state: { verifiedUserId: 1, billing: true } }),
        fixture.createMockSocket({ id: 'b', readerId: 42 }),
        fixture.createMockSocket({ id: 'c', readerId: 7 }),
      ];
      for (const socket of sockets) fixture.websocketService.sockets.set(socket.id, socket);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.licenseService.verifyLicense.mockRejectedValue(new LicenseError('switched off'));

      fixture.service.sendResourceListToAllLocalReaders();
      await jest.advanceTimersByTimeAsync(0);

      for (const socket of sockets) expect(socket.sendMessage).toHaveBeenCalledTimes(1);
      expect(fixture.attractapService.findReaderById.mock.calls.flat().sort()).toEqual([42, 7]);
      expect(sockets[0].sendMessage.mock.calls[0][0].data.payload).not.toHaveProperty('billing');
    });

    it('still sends the other readers their list when one fails', async () => {
      const failing = fixture.createMockSocket({ id: 'a', readerId: 42 });
      const other = fixture.createMockSocket({ id: 'b', readerId: 7 });
      fixture.websocketService.sockets.set('a', failing);
      fixture.websocketService.sockets.set('b', other);
      fixture.attractapService.findReaderById.mockImplementation(async (id: number) => {
        if (id === 42) throw new Error('database is away');
        return fixture.createReaderFixture({ id });
      });

      fixture.service.sendResourceListToAllLocalReaders();
      await jest.advanceTimersByTimeAsync(0);

      expect(failing.sendMessage).not.toHaveBeenCalled();
      expect(other.sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  describe('per-resource card access', () => {
    it('keeps users isolated while sharing list queries and same-user permission results', async () => {
      const a = fixture.createMockSocket({ id: 'a', state: { verifiedUserId: 1 } });
      const b = fixture.createMockSocket({ id: 'b', state: { verifiedUserId: 2 } });
      const c = fixture.createMockSocket({ id: 'c', state: { verifiedUserId: 1 } });
      const guest = fixture.createMockSocket({ id: 'guest' });
      for (const socket of [a, b, c, guest]) fixture.websocketService.sockets.set(socket.id, socket);
      fixture.attractapService.findReaderById.mockResolvedValue(
        fixture.createReaderFixture({
          resources: [
            { id: 10, name: 'Laser', supervisionMode: SupervisionMode.SUPERVISION_ALLOWED },
            { id: 20, name: 'Printer', supervisionMode: SupervisionMode.SUPERVISION_REQUIRED },
          ],
        }),
      );
      fixture.resourceUsageService.canControllResource.mockImplementation(
        async (resourceId, user) => resourceId === 10 && user.id === 1,
      );
      fixture.resourceMaintenanceService.getMaintenanceManagedResourceIds.mockImplementation(async (user) =>
        user.id === 2 ? new Set([20]) : new Set(),
      );
      await fixture.service.sendResourceList(42);
      const payload = (socket: any) => socket.sendMessage.mock.calls[0][0].data.payload;
      expect(payload(a).authenticatedUsername).toBe('user-1');
      expect(payload(a).authenticatedDisplayName).toBe('Una User');
      expect(payload(b).authenticatedDisplayName).toBe('user-2');
      expect(payload(b).authenticatedUsername).toBe('user-2');
      expect(payload(c)).toBe(payload(a));
      expect(payload(a).resources[0]).toMatchObject({ hasIntroduction: true, requiresSupervisor: false });
      expect(payload(b).resources[0]).toMatchObject({ hasIntroduction: false, requiresSupervisor: true });
      expect(payload(a).resources[1]).toMatchObject({
        hasIntroduction: false,
        requiresSupervisor: true,
        canManageMaintenance: false,
      });
      expect(payload(b).resources[1]).toMatchObject({ canManageMaintenance: true });
      expect(payload(guest).resources[0]).not.toHaveProperty('hasIntroduction');
      expect(fixture.resourceUsageService.canControllResource).toHaveBeenCalledTimes(4);
      expect(fixture.resourceUsageService.getActiveSessions).toHaveBeenCalledTimes(1);
      expect(fixture.resourceMaintenanceService.getMaintenanceManagedResourceIds).toHaveBeenCalledTimes(2);
      expect(fixture.resourceMaintenanceService.getMaintenanceManagedResourceIds).toHaveBeenCalledWith(
        expect.objectContaining({ id: 1 }),
        [10, 20],
        expect.any(Set),
      );
    });

    it('discards personalized results if another card arrives during authorization', async () => {
      const socket = fixture.createMockSocket({ state: { verifiedUserId: 1 } });
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceUsageService.canControllResource.mockImplementation(async () => {
        socket.state.verifiedUserId = 2;
        return true;
      });
      await fixture.service.sendResourceListToSocket(socket);
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('correlates explicit refreshes and versions snapshots before asynchronous work', async () => {
      const socket = fixture.createMockSocket({ state: { verifiedUserId: 1 } });
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      let release: () => void;
      const held = new Promise<boolean>((resolve) => {
        release = () => resolve(false);
      });
      fixture.resourceUsageService.canControllResource.mockReturnValueOnce(held).mockResolvedValue(true);
      const oldBroadcast = fixture.service.sendResourceListToSocket(socket);
      // Advance through reader/user/permission awaits to the held authorization.
      while (!fixture.resourceUsageService.canControllResource.mock.calls.length) await Promise.resolve();
      await fixture.service.sendResourceListToSocket(socket, { requestId: 880 });
      release();
      await oldBroadcast;
      const [fresh, old] = socket.sendMessage.mock.calls.map(([event]) => event.data.payload);
      expect(fresh).toMatchObject({ requestId: 880, revision: 2 });
      expect(old.revision).toBe(1);
      expect(old).not.toHaveProperty('requestId');
    });

    it('fails closed for a deleted user', async () => {
      const socket = fixture.createMockSocket({ state: { verifiedUserId: 1 } });
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      (fixture.service as any).usersService.findOne.mockResolvedValue(null);
      await fixture.service.sendResourceListToSocket(socket);
      const payload = socket.sendMessage.mock.calls[0][0].data.payload;
      expect(payload.authenticatedUsername).toBe('');
      expect(payload.resources[0]).not.toHaveProperty('hasIntroduction');
    });
  });

  describe('sendResourceListToReadersWithResources', () => {
    it('builds one resource list per reader when several sockets match', async () => {
      const s1 = fixture.createMockSocket({ id: 's1', readerId: 42 });
      const s2 = fixture.createMockSocket({ id: 's2', readerId: 42 });
      fixture.websocketService.sockets.set('s1', s1);
      fixture.websocketService.sockets.set('s2', s2);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      fixture.service.sendResourceListToReadersWithResources([10]);
      await jest.runAllTimersAsync();

      expect(fixture.attractapService.findReaderById).toHaveBeenCalledTimes(1);
      expect(fixture.resourceIntroducersService.getManyForResources).toHaveBeenCalledTimes(1);
      expect(s1.sendMessage).toHaveBeenCalledTimes(1);
      expect(s2.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('refreshes a reader when any of several resources match', async () => {
      const s1 = fixture.createMockSocket({ id: 's1', readerId: 42 });
      fixture.websocketService.sockets.set('s1', s1);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      fixture.service.sendResourceListToReadersWithResources([10, 20]);
      await jest.runAllTimersAsync();

      expect(s1.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('does not refresh readers when no resources are affected', async () => {
      const s1 = fixture.createMockSocket({ id: 's1', readerId: 42 });
      fixture.websocketService.sockets.set('s1', s1);
      const spy = jest.spyOn(fixture.service, 'sendResourceList').mockResolvedValue(undefined);

      fixture.service.sendResourceListToReadersWithResources([]);

      expect(spy).not.toHaveBeenCalled();
    });

    it('coalesces rapid events and filters by every affected resource', async () => {
      const socket = fixture.createMockSocket({ readerId: 42 });
      fixture.websocketService.sockets.set('socket', socket);
      const spy = jest.spyOn(fixture.service, 'sendResourceList').mockResolvedValue(undefined);

      fixture.service.sendResourceListToReadersWithResources([10]);
      fixture.service.sendResourceListToReadersWithResources([11, 12]);
      await jest.runAllTimersAsync();

      expect(spy).toHaveBeenCalledWith(42, new Set([10, 11, 12]));
    });

    it('sends at the first debounce deadline while events continue arriving', async () => {
      const socket = fixture.createMockSocket({ readerId: 42 });
      fixture.websocketService.sockets.set('socket', socket);
      const spy = jest.spyOn(fixture.service, 'sendResourceList').mockResolvedValue(undefined);

      fixture.service.sendResourceListToReadersWithResources([10]);
      await jest.advanceTimersByTimeAsync(100);
      fixture.service.sendResourceListToReadersWithResources([11]);
      await jest.advanceTimersByTimeAsync(100);

      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(42, new Set([10, 11]));
    });
  });

  describe('sendResourceListToSocket', () => {
    it('throws "Reader not found" when the reader does not exist', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(null);
      const socket = fixture.createMockSocket({ readerId: 42 });

      await expect(fixture.service.sendResourceListToSocket(socket)).rejects.toThrow('Reader not found: 42');

      expect(fixture.attractapService.findReaderById).toHaveBeenCalledWith(42);
      expect(socket.sendMessage).not.toHaveBeenCalled();
    });

    it('returns without sending when onlyIfResourceMatches.resourceIds do not include a reader resource', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket, { resourceIds: new Set([999]) });

      expect(socket.sendMessage).not.toHaveBeenCalled();
      expect(fixture.resourceUsageService.getActiveSessions).not.toHaveBeenCalled();
    });

    it('sends the resource list when onlyIfResourceMatches.resourceIds include a reader resource', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket, { resourceIds: new Set([10]) });

      expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('builds the full RESOURCE_LIST payload on the happy path', async () => {
      const startTime = new Date('2026-06-04T10:00:00.000Z');
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
        new Map([
          [10, [{ id: 99, user: { username: 'active-user', firstName: 'Ada', lastName: 'Active' }, startTime }]],
        ]),
      );
      fixture.resourceMaintenanceService.getActiveMaintenanceResourceIds.mockResolvedValue(new Set([10]));
      fixture.resourceFlowsExecutorService.findButtons.mockResolvedValue([
        { id: 'node-1', data: { label: 'Start' }, resourceId: 10 },
        { id: 'not-listed', data: { label: 'Elsewhere' }, resourceId: 11 },
      ]);

      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      expect(fixture.attractapService.findReaderById).toHaveBeenCalledWith(42);
      expect(fixture.resourceUsageService.getActiveSessions).toHaveBeenCalledWith([10]);
      expect(fixture.resourceMaintenanceService.getActiveMaintenanceResourceIds).toHaveBeenCalledWith([10]);
      expect(fixture.resourceFlowsExecutorService.findButtons).toHaveBeenCalledWith([10]);
      expect(fixture.resourceIntroducersService.getManyForResources).toHaveBeenCalledWith(
        [10],
        ResourceIntroducerType.INTRODUCER,
      );

      expect(socket.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            type: AttractapEventType.RESOURCE_LIST,
            payload: {
              revision: 1,
              readerName: 'Front Door Reader',
              ledBrightness: 128,
              resources: [
                {
                  id: 10,
                  name: '3D Printer',
                  type: 'machine',
                  separateUnlockAndUnlatch: true,
                  accessOnly: false,
                  description: 'A printer',
                  allowTakeOver: false,
                  introducers: ['introducer-a'],
                  introducerDisplayNames: ['Ina Tutor'],
                  isUnderMaintenance: true,
                  imageVersion: '',
                  isHealthy: true,
                  healthReason: '',
                  // Maintenance wins over the running session.
                  status: 'maintenance',
                  maxParallelSessions: 1,
                  activeSessionCount: 1,
                  canStart: false,
                  ownUsageSession: null,
                  activeUsageSession: {
                    id: 99,
                    user: { username: 'active-user', displayName: 'Ada Active' },
                    startTime: startTime.toISOString(),
                    startTimeUtcOffsetMinutes: processOffsetMinutes(startTime),
                  },
                  activeUsageSessions: [
                    {
                      id: 99,
                      user: { username: 'active-user', displayName: 'Ada Active' },
                      startTime: startTime.toISOString(),
                      startTimeUtcOffsetMinutes: processOffsetMinutes(startTime),
                    },
                  ],
                  flowButtons: [{ id: 'node-1', label: 'Start' }],
                },
              ],
            },
          }),
        }),
      );
    });

    it('marks an access-only door', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(
        fixture.createReaderFixture({
          resources: [{ id: 10, name: 'Side Door', type: 'door', separateUnlockAndUnlatch: false, accessOnly: true }],
        }),
      );
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      const [resource] = socket.sendMessage.mock.calls[0][0].data.payload.resources;
      expect(resource).toMatchObject({ type: 'door', accessOnly: true, separateUnlockAndUnlatch: false });
    });

    it('never marks a machine access only', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(
        fixture.createReaderFixture({ resources: [{ id: 10, name: 'Lathe', type: 'machine', accessOnly: true }] }),
      );
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      expect(socket.sendMessage.mock.calls[0][0].data.payload.resources[0].accessOnly).toBe(false);
    });

    it('includes introducers inherited from resource groups', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceIntroducersService.getManyForResources.mockResolvedValue(
        new Map([[10, [{ user: { username: 'direct-introducer' } }, { user: { username: 'group-introducer' } }]]]),
      );

      const socket = fixture.createMockSocket();
      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      expect((sent.data.payload as any).resources[0].introducers).toEqual(['direct-introducer', 'group-introducer']);
    });

    it('omits deleted introducers from the resource list', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceIntroducersService.getManyForResources.mockResolvedValue(
        new Map([[10, [{ user: null }, { user: { username: 'introducer' } }]]]),
      );

      const socket = fixture.createMockSocket();
      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      expect((sent.data.payload as any).resources[0].introducers).toEqual(['introducer']);
    });

    it('reports isHealthy=false with a combined reason when there are unhealthy entries', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceHealthService.listForResources.mockResolvedValue(
        new Map([
          [
            10,
            [
              { identifier: 'temp', status: 'unhealthy', reason: 'overheating' },
              { identifier: '', status: 'unhealthy', reason: 'not connected' },
              { identifier: 'idle', status: 'healthy', reason: null },
            ],
          ],
        ]),
      );

      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      expect(fixture.resourceHealthService.listForResources).toHaveBeenCalledWith([10]);
      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      const resource = (sent.data.payload as any).resources[0];
      expect(resource.isHealthy).toBe(false);
      expect(resource.healthReason).toBe('temp: overheating\nnot connected');
    });

    it('reports isHealthy=true with an empty reason when all entries are healthy', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceHealthService.listForResources.mockResolvedValue(
        new Map([[10, [{ identifier: '', status: 'healthy', reason: null }]]]),
      );

      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      const resource = (sent.data.payload as any).resources[0];
      expect(resource.isHealthy).toBe(true);
      expect(resource.healthReason).toBe('');
    });

    it('sends a per-instant UTC offset alongside the session start time so the reader renders local wall-clock time', async () => {
      // Two timestamps the same Europe/Berlin day are on opposite sides of nothing, but a winter
      // and a summer instant differ by the DST offset. Computing per-timestamp keeps both correct.
      const summer = new Date('2026-07-01T10:00:00.000Z');
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
        new Map([[10, [{ user: { username: 'active-user' }, startTime: summer }]]]),
      );

      const socket = fixture.createMockSocket();
      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      const session = (sent.data.payload as any).resources[0].activeUsageSession;
      // The offset of the server zone at that exact instant (DST-correct).
      expect(session.startTimeUtcOffsetMinutes).toBe(processOffsetMinutes(summer));
    });

    it('lists all sessions with count and limit for a reader without a card holder', async () => {
      const startTime = new Date('2026-06-04T10:00:00.000Z');
      const reader = fixture.createReaderFixture();
      reader.resources[0].maxParallelSessions = 3;
      fixture.attractapService.findReaderById.mockResolvedValue(reader);
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
        new Map([
          [
            10,
            [
              { id: 1, userId: 5, user: { username: 'early' }, startTime },
              { id: 2, userId: 7, user: { username: 'me' }, startTime, supervisorUser: { username: 'boss' } },
            ],
          ],
        ]),
      );
      const socket = fixture.createMockSocket();
      await fixture.service.sendResourceListToSocket(socket);
      const anonymous = ((socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent).data.payload as any;
      expect(anonymous.resources[0]).toMatchObject({
        maxParallelSessions: 3,
        activeSessionCount: 2,
        canStart: true,
        ownUsageSession: null,
        activeUsageSession: { id: 2 },
      });
      expect(anonymous.resources[0].activeUsageSessions.map((s: { id: number }) => s.id)).toEqual([1, 2]);
      expect(anonymous.resources[0].activeUsageSessions[1].supervisorUsername).toBe('boss');
      expect(anonymous.resources[0]).not.toHaveProperty('canEndOtherSessions');
    });

    it('personalises canStart, the own session (listed first) and canEndOtherSessions per card holder', async () => {
      const startTime = new Date('2026-06-04T10:00:00.000Z');
      const reader = fixture.createReaderFixture();
      reader.resources[0].maxParallelSessions = 4;
      fixture.attractapService.findReaderById.mockResolvedValue(reader);
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
        new Map([
          [
            10,
            [
              { id: 1, userId: 5, user: { username: 'early' }, startTime },
              { id: 2, userId: 7, user: { username: 'owner' }, startTime },
              { id: 3, userId: 8, user: { username: 'late' }, startTime },
            ],
          ],
        ]),
      );
      // User 9 maintains the machine; user 6 manages resources; owner 7 and stranger 4 have neither.
      fixture.resourceIntroducersService.canMaintain.mockImplementation(async (_resourceId, userId) => userId === 9);
      (fixture.service as any).rbacService.getEffectivePermissions.mockImplementation(async (userId: number) =>
        userId === 6 ? new Set(['resources.update']) : new Set(),
      );
      const sockets = [7, 4, 9, 6].map((userId) =>
        fixture.createMockSocket({ id: `s${userId}`, state: { verifiedUserId: userId } }),
      );
      for (const socket of sockets) fixture.websocketService.sockets.set(socket.id, socket);
      await fixture.service.sendResourceList(42);
      const [owner, stranger, maintainer, manager] = sockets.map(
        (socket) => (socket.sendMessage as jest.Mock).mock.calls[0][0].data.payload.resources[0],
      );
      const ids = (resource: any) => resource.activeUsageSessions.map((s: { id: number }) => s.id);

      expect(owner).toMatchObject({
        canStart: false,
        ownUsageSession: { id: 2, user: { username: 'owner' } },
        activeUsageSession: { id: 2 },
        canEndOtherSessions: false,
      });
      expect(ids(owner)).toEqual([2, 1, 3]);
      expect(stranger).toMatchObject({ canStart: true, ownUsageSession: null, canEndOtherSessions: false });
      expect(ids(stranger)).toEqual([1, 2, 3]);
      expect(maintainer).toMatchObject({ canStart: true, isIntroducer: false, canEndOtherSessions: true });
      expect(manager).toMatchObject({ canStart: true, canManageResource: true, canEndOtherSessions: true });
      // resources.update already decides; no introducer lookup is needed for the manager.
      expect(fixture.resourceIntroducersService.canMaintain).not.toHaveBeenCalledWith(10, 6, true);
    });

    it('caps the listed sessions at 16 with the own session first while counting all of them', async () => {
      const startTime = new Date('2026-06-04T10:00:00.000Z');
      const reader = fixture.createReaderFixture();
      reader.resources[0].maxParallelSessions = 50;
      fixture.attractapService.findReaderById.mockResolvedValue(reader);
      const sessions = Array.from({ length: 20 }, (_, index) => ({
        id: index + 1,
        userId: 100 + index,
        user: { username: `user-${index}` },
        startTime,
      }));
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(new Map([[10, sessions]]));
      const guest = fixture.createMockSocket({ id: 'guest' });
      const lastStarter = fixture.createMockSocket({ id: 'last', state: { verifiedUserId: 119 } });
      fixture.websocketService.sockets.set(guest.id, guest);
      fixture.websocketService.sockets.set(lastStarter.id, lastStarter);
      await fixture.service.sendResourceList(42);
      const resource = (socket: any) => socket.sendMessage.mock.calls[0][0].data.payload.resources[0];

      expect(resource(guest).activeSessionCount).toBe(20);
      expect(resource(guest).activeUsageSessions.map((s: { id: number }) => s.id)).toEqual(
        Array.from({ length: 16 }, (_, index) => index + 1),
      );
      expect(resource(lastStarter).activeSessionCount).toBe(20);
      expect(resource(lastStarter).activeUsageSessions).toHaveLength(16);
      expect(resource(lastStarter).activeUsageSessions[0]).toMatchObject({ id: 20, user: { username: 'user-19' } });
      expect(Object.keys(resource(lastStarter).activeUsageSessions[1]).sort()).toEqual(
        ['id', 'startTime', 'startTimeUtcOffsetMinutes', 'user'].sort(),
      );
    });

    it('reports a full machine as not startable', async () => {
      const startTime = new Date('2026-06-04T10:00:00.000Z');
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(
        new Map([[10, [{ id: 1, userId: 5, user: { username: 'early' }, startTime }]]]),
      );
      const socket = fixture.createMockSocket();
      await fixture.service.sendResourceListToSocket(socket);
      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      expect((sent.data.payload as any).resources[0]).toMatchObject({
        maxParallelSessions: 1,
        activeSessionCount: 1,
        canStart: false,
      });
    });

    it('emits activeUsageSession=null when there is no active session', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceUsageService.getActiveSessions.mockResolvedValue(new Map([[10, []]]));

      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      expect((sent.data.payload as any).resources[0].activeUsageSession).toBeNull();
    });

    it('falls back to node.id for the flowButton label when data.label is empty', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      fixture.resourceFlowsExecutorService.findButtons.mockResolvedValue([
        { id: 'fallback-id', data: { label: '' }, resourceId: 10 },
      ]);

      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      const sent = (socket.sendMessage as jest.Mock).mock.calls[0][0] as AttractapEvent;
      expect((sent.data.payload as any).resources[0].flowButtons).toEqual([
        { id: 'fallback-id', label: 'fallback-id' },
      ]);
    });

    it('logs a debug message before sending', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      const socket = fixture.createMockSocket({ id: 'sock-debug' });

      await fixture.service.sendResourceListToSocket(socket);

      // Only the socket and counts: the payload names the logged-in user and every resource.
      expect((fixture.service as any).logger.debug).toHaveBeenCalledWith(
        expect.stringMatching(/^Sending resource list to socket sock-debug \(revision \d+, \d+ resources\)$/),
      );
    });

    it('proceeds to send when onlyIfResourceMatches is provided without a resourceId', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket, {});

      expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  describe('resources a reader keeps', () => {
    // Attached in reverse name order, so the payload has to sort before it cuts.
    const readerWith = (count: number) =>
      fixture.createReaderFixture({
        resources: Array.from({ length: count }, (_, index) => ({
          id: 100 + index,
          name: `Machine ${String.fromCharCode(97 + index)}`,
          type: 'machine',
        })).reverse(),
      });
    const sentIds = (socket: any) =>
      socket.sendMessage.mock.calls[0][0].data.payload.resources.map((resource: { id: number }) => resource.id);
    const firstIds = (count: number) => Array.from({ length: count }, (_, index) => 100 + index);

    it('sends only the first MAX_READER_RESOURCES resources by name to a reader with more', async () => {
      fixture.attractapService.findReaderById.mockResolvedValue(readerWith(MAX_READER_RESOURCES + 3));
      const guest = fixture.createMockSocket({ id: 'guest' });
      const member = fixture.createMockSocket({ id: 'member', state: { verifiedUserId: 1 } });

      await fixture.service.sendResourceListToSocket(guest);
      await fixture.service.sendResourceListToSocket(member);

      expect(sentIds(guest)).toEqual(firstIds(MAX_READER_RESOURCES));
      expect(sentIds(member)).toEqual(firstIds(MAX_READER_RESOURCES));
      // Nothing is looked up for the resources that are not sent.
      expect(fixture.resourceUsageService.getActiveSessions).toHaveBeenCalledWith(firstIds(MAX_READER_RESOURCES));
      expect(fixture.resourceUsageService.canControllResource).toHaveBeenCalledTimes(MAX_READER_RESOURCES);
    });

    it.each([MAX_READER_RESOURCES, 3])('sends every resource, sorted by name, to a reader with %i', async (count) => {
      fixture.attractapService.findReaderById.mockResolvedValue(readerWith(count));
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket);

      expect(sentIds(socket)).toEqual(firstIds(count));
    });

    it('still refreshes the reader for a change of an attached resource it is not sent', async () => {
      // A rename can move that resource into the listed ones.
      fixture.attractapService.findReaderById.mockResolvedValue(readerWith(MAX_READER_RESOURCES + 3));
      const socket = fixture.createMockSocket();

      await fixture.service.sendResourceListToSocket(socket, { resourceIds: new Set([100 + MAX_READER_RESOURCES]) });

      expect(sentIds(socket)).toEqual(firstIds(MAX_READER_RESOURCES));
    });
  });

  describe('full sends supersede pending debounced sends', () => {
    it('sends a reader one list when a resource changes just before the reader is edited', async () => {
      // A new resource, then an edit that attaches it: the debounced send would repeat the edit's list.
      const socket = fixture.createMockSocket({ readerId: 42 });
      fixture.websocketService.sockets.set('socket', socket);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      fixture.service.sendResourceListToReadersWithResources([10]);
      await fixture.service.sendResourceList(42);
      await jest.runAllTimersAsync();

      expect(socket.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('keeps a debounced send for a change that comes in after the full send', async () => {
      const socket = fixture.createMockSocket({ readerId: 42 });
      fixture.websocketService.sockets.set('socket', socket);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      await fixture.service.sendResourceList(42);
      fixture.service.sendResourceListToReadersWithResources([10]);
      await jest.runAllTimersAsync();

      expect(socket.sendMessage).toHaveBeenCalledTimes(2);
    });

    it('keeps a pending debounced send when a resource-filtered send runs', async () => {
      const socket = fixture.createMockSocket({ readerId: 42 });
      fixture.websocketService.sockets.set('socket', socket);
      fixture.attractapService.findReaderById.mockResolvedValue(fixture.createReaderFixture());

      fixture.service.sendResourceListToReadersWithResources([10]);
      await fixture.service.sendResourceList(42, new Set([10]));
      await jest.runAllTimersAsync();

      expect(socket.sendMessage).toHaveBeenCalledTimes(2);
    });
  });
});
