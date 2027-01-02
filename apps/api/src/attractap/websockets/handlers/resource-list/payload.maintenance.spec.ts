/* eslint-disable @typescript-eslint/no-explicit-any */
import { ResourceHealthStatus } from '@attraccess/application-models';
import { licenseStub } from '../../../../license/license-stub.test-fixture';
import { LicenseError } from '../../../../license/license.service';
import { createMaintenanceStoreFake } from '../../../../resources/maintenances/maintenance.service.maintenance-service.test-fixture';
import { ResourceMaintenanceService } from '../../../../resources/maintenances/maintenance.service';
import { readerTimeZoneStub } from '../../reader-time-zone.test-fixture';
import { registerResourceListServiceFixture } from './service.test-fixture';

/** capabilities.maintenance: the reason, the expected end and, for maintainers, the open problem reports. */
describe('resource list payload: maintenance', () => {
  const fixture = registerResourceListServiceFixture();
  const now = new Date('2026-12-12T13:00:00Z');

  const maintenance = (id: number, start: string, end: string | null, reason: string | null) => ({
    id,
    resourceId: 10,
    startTime: new Date(start),
    endTime: end && new Date(end),
    reason,
  });

  beforeEach(() => {
    jest.setSystemTime(now);
    fixture.attractapService.findReaderById.mockResolvedValue(
      fixture.createReaderFixture({
        resources: [
          { id: 10, name: 'Mill', type: 'machine' },
          { id: 20, name: 'Saw', type: 'machine' },
        ],
      }),
    );
  });

  function inMaintenance(...active: ReturnType<typeof maintenance>[]) {
    fixture.resourceMaintenanceService.getActiveMaintenanceResourceIds.mockResolvedValue(new Set([10]));
    fixture.resourceMaintenanceService.getActiveMaintenances.mockResolvedValue(active);
  }

  function managing() {
    fixture.resourceMaintenanceService.getMaintenanceManagedResourceIds.mockResolvedValue(new Set([10]));
    fixture.maintenanceRequestService.getOpenRequests.mockResolvedValue(
      new Map([[10, { count: 3, newestAt: new Date('2026-12-12T11:00:00Z') }]]),
    );
  }

  async function list(state: Record<string, unknown>) {
    const socket = fixture.createMockSocket({ state: { verifiedUserId: null, ...state } });
    await fixture.service.sendResourceListToSocket(socket);
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload.resources as any[];
  }

  it('shows everybody at the reader the reason, the start and the expected end', async () => {
    inMaintenance(maintenance(1, '2026-12-12T12:10:00Z', '2026-12-12T15:00:00Z', 'Spindle bearing'));
    const expected = {
      count: 1,
      reason: 'Spindle bearing',
      reasonShortened: false,
      startTime: '2026-12-12T12:10:00.000Z',
      startTimeUtcOffsetMinutes: expect.any(Number),
      endTime: '2026-12-12T15:00:00.000Z',
      endTimeUtcOffsetMinutes: expect.any(Number),
      overdue: false,
    };
    const [mill, saw] = await list({ maintenance: true });
    expect(mill.maintenance).toEqual(expected);
    expect(saw).not.toHaveProperty('maintenance');
    expect((await list({ maintenance: true, verifiedUserId: 1 }))[0].maintenance).toEqual(expected);
  });

  it('gives the start and the end each the offset of its own day', async () => {
    const summerUntilNovember = (at: Date) => (at < new Date('2026-11-01T00:00:00Z') ? 120 : 60);
    (fixture.service as any).readerTimeZone = readerTimeZoneStub(summerUntilNovember);
    inMaintenance(maintenance(1, '2026-10-28T10:00:00Z', '2026-11-04T10:00:00Z', 'Belt'));
    expect((await list({ maintenance: true }))[0].maintenance).toMatchObject({
      startTimeUtcOffsetMinutes: 120,
      endTimeUtcOffsetMinutes: 60,
    });
  });

  it('merges several: earliest start, latest end, all reasons, open when one has no end', async () => {
    const first = maintenance(1, '2026-12-10T08:00:00Z', '2026-12-11T08:00:00Z', 'Belt');
    inMaintenance(first, maintenance(2, '2026-12-12T08:00:00Z', '2026-12-12T09:00:00Z', 'Oil'));
    expect((await list({ maintenance: true }))[0].maintenance).toMatchObject({
      count: 2,
      reason: 'Belt\nOil',
      startTime: '2026-12-10T08:00:00.000Z',
      endTime: '2026-12-12T09:00:00.000Z',
      overdue: true,
    });

    inMaintenance(first, maintenance(2, '2026-12-12T08:00:00Z', null, null));
    expect((await list({ maintenance: true }))[0].maintenance).toMatchObject({
      reason: 'Belt',
      endTime: null,
      endTimeUtcOffsetMinutes: null,
      overdue: false,
    });
  });

  it('keeps the list small: a long reason is shortened and marked', async () => {
    inMaintenance(maintenance(1, '2026-12-12T12:10:00Z', null, 'ö'.repeat(1000)));
    const listed = (await list({ maintenance: true }))[0].maintenance;
    expect(listed.reasonShortened).toBe(true);
    expect(Array.from(listed.reason)).toHaveLength(160);
  });

  it('sends nothing new to a reader that does not announce it', async () => {
    inMaintenance(maintenance(1, '2026-12-12T12:10:00Z', null, 'Spindle bearing'));
    managing();
    for (const state of [{}, { verifiedUserId: 1 }]) {
      const [mill] = await list(state);
      expect(mill.isUnderMaintenance).toBe(true);
      expect(mill).not.toHaveProperty('maintenance');
      expect(mill).not.toHaveProperty('maintenanceManagement');
    }
    expect(fixture.resourceMaintenanceService.getActiveMaintenances).not.toHaveBeenCalled();
    expect(fixture.maintenanceRequestService.getOpenRequests).not.toHaveBeenCalled();
  });

  it('names a fault without a reason in the language of the reader', async () => {
    fixture.resourceHealthService.listForResources.mockResolvedValue(
      new Map([[10, [{ identifier: 'Extraction', reason: null, status: ResourceHealthStatus.UNHEALTHY }]]]),
    );
    (fixture.service as any).settingsService.resolveLanguage.mockResolvedValue('de');
    for (const state of [{}, { verifiedUserId: 1 }]) {
      expect((await list({ maintenance: true, ...state }))[0].healthReason).toBe('Extraction: Störung');
      // Older firmware keeps its list as it was.
      expect((await list(state))[0].healthReason).toBe('Extraction: Unhealthy');
    }
  });

  it('counts open reports for maintainers of the machine only', async () => {
    managing();
    const [mill, saw] = await list({ maintenance: true, verifiedUserId: 1 });
    expect(mill.maintenanceManagement).toEqual({ licensed: true, openReports: 3, newestReportAgeSeconds: 7200 });
    expect(saw).not.toHaveProperty('maintenanceManagement');
    expect(fixture.maintenanceRequestService.getOpenRequests).toHaveBeenCalledWith([10]);
    expect((await list({ maintenance: true }))[0]).not.toHaveProperty('maintenanceManagement');
  });

  it('tells a maintainer without the license only that they may clear faults', async () => {
    managing();
    fixture.licenseService.verifyLicense.mockRejectedValue(new LicenseError('no maintenance module'));
    const [mill] = await list({ maintenance: true, verifiedUserId: 1 });
    expect(mill.maintenanceManagement).toEqual({ licensed: false, openReports: 0, newestReportAgeSeconds: null });
    expect(mill.canRequestMaintenance).toBe(false);
    expect(fixture.maintenanceRequestService.getOpenRequests).not.toHaveBeenCalled();
  });

  it.each([true, false])('offers nothing on a machine the person may not see (licensed: %s)', async (licensed) => {
    managing();
    if (!licensed) fixture.licenseService.verifyLicense.mockRejectedValue(new LicenseError('no maintenance module'));
    fixture.listVisibility.filterVisible.mockResolvedValue([20]);
    const [mill] = await list({ maintenance: true, verifiedUserId: 1 });
    expect(mill).not.toHaveProperty('maintenanceManagement');
    expect(mill.canRequestMaintenance).toBe(false);
    expect(fixture.maintenanceRequestService.getOpenRequests).not.toHaveBeenCalled();
  });

  it('shows no stored maintenance while the module is missing, and shows it again afterwards', async () => {
    const license = licenseStub();
    const store = createMaintenanceStoreFake();
    store.activeResourceIds.mockResolvedValue(new Set([10]));
    store.activeOf.mockResolvedValue([maintenance(1, '2026-12-12T12:10:00Z', null, 'Spindle bearing')]);
    Object.assign(fixture.service, {
      licenseService: license.service,
      resourceMaintenanceService: new ResourceMaintenanceService(
        store as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
        license.service,
      ),
    });
    const state = { maintenance: true, verifiedUserId: 1 };
    const inUse = { isUnderMaintenance: true, canRequestMaintenance: true, maintenance: { reason: 'Spindle bearing' } };
    expect((await list(state))[0]).toMatchObject(inUse);

    license.missing.add('maintenance');
    const [hidden] = await list(state);
    expect(hidden).toMatchObject({ isUnderMaintenance: false, canRequestMaintenance: false });
    expect(hidden).not.toHaveProperty('maintenance');

    license.missing.clear();
    expect((await list(state))[0]).toMatchObject(inUse);
  });
});
