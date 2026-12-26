/* eslint-disable @typescript-eslint/no-explicit-any -- Partial protocol mocks, as in the other reader handler tests. */
import { MaintenanceRequestStatus, ResourceHealthStatus } from '@attraccess/application-models';
import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { LicenseError, LicenseService } from '../../../../license/license.service';
import { ResourceHealthService } from '../../../../resources/health/resource-health.service';
import { MaintenanceAlreadyActiveError } from '../../../../resources/maintenances/errors/maintenance-already-active.error';
import { MaintenanceAlreadyFinishedError } from '../../../../resources/maintenances/errors/maintenance-already-finished.error';
import { MaintenanceRequestAlreadyResolvedError } from '../../../../resources/maintenances/errors/maintenance-request-already-resolved.error';
import { MaintenanceRequestService } from '../../../../resources/maintenances/maintenance-request.service';
import { ResourceMaintenanceService } from '../../../../resources/maintenances/maintenance.service';
import { ResourceListVisibilityService } from '../../../../resources/visibility/resource-list-visibility.service';
import { SettingsService } from '../../../../settings/settings.service';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { UsersService } from '../../../../users-and-auth/users/users.service';
import { AttractapService } from '../../../attractap.service';
import { ReaderTimeZoneService } from '../../reader-time-zone.service';
import { readerTimeZoneStub } from '../../reader-time-zone.test-fixture';
import { ResourceUsageService } from '../../../../resources/usage/sessions/resource-usage.service';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { AttractapMaintenanceHandler, REPEATED_ACTION_WINDOW_MS } from './maintenance.handler';
import { faultText } from './reader-maintenance';

const RESOURCE = 5;
const MANAGER = 7;
/** A zone that leaves daylight saving time on 1 November 2026. */
const summerUntilNovember = (at: Date) => (at < new Date('2026-11-01T00:00:00Z') ? 120 : 60);

describe('AttractapMaintenanceHandler', () => {
  let handler: AttractapMaintenanceHandler;
  let socket: any;
  let managed: Set<number>;
  let verifyLicense: jest.Mock;
  let canSee: jest.Mock;
  let maintenances: Record<string, jest.Mock>;
  let requests: Record<string, jest.Mock>;
  let health: Record<string, jest.Mock>;
  let user: { id: number; locale: string; isDisabled?: boolean };

  const report = (overrides = {}) => ({
    id: 3,
    resourceId: RESOURCE,
    reason: 'Blade is dull',
    status: MaintenanceRequestStatus.OPEN,
    createdAt: new Date('2026-12-12T11:40:00Z'),
    createdByUser: { id: 9, username: 'kim', firstName: 'Kim', lastName: 'Sommer' },
    resolvedAt: null,
    ...overrides,
  });
  const maintenance = (overrides = {}) => ({
    id: 20,
    resourceId: RESOURCE,
    reason: 'Belt',
    startTime: new Date('2026-12-12T10:00:00Z'),
    endTime: null,
    completedAt: null,
    ...overrides,
  });
  const fault = (id: number, overrides = {}) => ({
    id,
    identifier: 'Extraction',
    reason: 'No signal',
    status: ResourceHealthStatus.UNHEALTHY,
    lastReportedAt: new Date('2026-12-12T11:40:00Z'),
    ...overrides,
  });

  beforeEach(async () => {
    managed = new Set([RESOURCE]);
    user = { id: MANAGER, locale: 'de' };
    verifyLicense = jest.fn().mockResolvedValue({});
    canSee = jest.fn().mockResolvedValue(true);
    maintenances = {
      getActiveMaintenances: jest.fn().mockResolvedValue([]),
      getMaintenanceManagedResourceIds: jest.fn(async () => managed),
      getMaintenanceById: jest.fn().mockResolvedValue(maintenance()),
      startMaintenanceNow: jest.fn().mockResolvedValue(maintenance()),
      finishMaintenance: jest.fn().mockResolvedValue(maintenance()),
    };
    requests = {
      listRequests: jest.fn().mockResolvedValue({ data: [report()], total: 1, page: 1, limit: 4 }),
      getRequestById: jest.fn().mockResolvedValue(report()),
      resolveRequest: jest.fn().mockResolvedValue(report()),
      getOpenRequests: jest.fn().mockResolvedValue(new Map([[RESOURCE, { count: 2, newestAt: new Date() }]])),
    };
    health = {
      listForResource: jest.fn().mockResolvedValue([]),
      clearEntry: jest.fn().mockResolvedValue(undefined),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AttractapMaintenanceHandler,
        // The real guard: the same checks every reader action passes.
        ResourceActionGuard,
        CardSessionService,
        {
          provide: AttractapService,
          useValue: { findReaderById: jest.fn().mockResolvedValue({ resources: [{ id: RESOURCE }] }) },
        },
        { provide: UsersService, useValue: { findOne: jest.fn(async () => user) } },
        { provide: ResourceUsageService, useValue: {} },
        { provide: ResourceMaintenanceService, useValue: maintenances },
        { provide: MaintenanceRequestService, useValue: requests },
        { provide: ResourceHealthService, useValue: health },
        { provide: LicenseService, useValue: { verifyLicense } },
        { provide: ResourceListVisibilityService, useValue: { canSee } },
        { provide: SettingsService, useValue: { resolveLanguage: jest.fn(async (locale) => locale) } },
        { provide: ReaderTimeZoneService, useValue: readerTimeZoneStub(summerUntilNovember) },
        { provide: RbacService, useValue: { getEffectivePermissions: jest.fn().mockResolvedValue(new Set()) } },
      ],
    }).compile();
    handler = moduleRef.get(AttractapMaintenanceHandler);
    socket = { readerId: 42, state: { verifiedUserId: MANAGER }, sendMessage: jest.fn().mockResolvedValue(true) };
  });

  const ask = async (
    method: keyof AttractapMaintenanceHandler,
    payload: Record<string, unknown> = {},
  ): Promise<Record<string, any>> => {
    await (handler[method] as any)(socket, { payload: { resourceId: RESOURCE, requestId: 8, ...payload } });
    return socket.sendMessage.mock.calls.at(-1)[0].data.payload;
  };
  const changes = () => [
    maintenances.startMaintenanceNow,
    maintenances.finishMaintenance,
    requests.resolveRequest,
    health.clearEntry,
  ];

  const managerActions: [keyof AttractapMaintenanceHandler, Record<string, unknown>][] = [
    ['handleStart', { reason: 'Belt' }],
    ['handleStart', { reportId: 3 }],
    ['handleFinish', { maintenanceId: 20 }],
    ['handleReports', {}],
    ['handleReport', { reportId: 3 }],
    ['handleDismissReport', { reportId: 3 }],
    ['handleClearFault', { faultId: 1 }],
  ];

  describe.each(managerActions)('%s %j', (method, payload) => {
    const refuses = async (error: string) => {
      const answer = await ask(method, payload);
      expect(answer).toMatchObject({ error, requestId: 8 });
      expect(JSON.stringify(answer)).not.toContain('Blade');
      changes().forEach((change) => expect(change).not.toHaveBeenCalled());
    };

    it('refuses somebody who may not manage the maintenance', async () => {
      managed = new Set();
      await refuses('MAINTENANCE_NOT_ALLOWED');
    });

    it('refuses a machine the person may not see', async () => {
      canSee.mockResolvedValue(false);
      await refuses('RESOURCE_NOT_FOUND');
    });

    it('refuses without a signed-in card, for a foreign resource and for a disabled person', async () => {
      user.isDisabled = true;
      await refuses('USER_NOT_FOUND');
      expect(await ask(method, { ...payload, resourceId: 6 })).toMatchObject({
        error: 'RESOURCE_NOT_ASSOCIATED_WITH_READER',
      });
      socket.state.verifiedUserId = null;
      await refuses('USER_NOT_AUTHENTICATED');
    });

    if (method !== 'handleClearFault') {
      it('refuses without the maintenance license', async () => {
        verifyLicense.mockRejectedValue(new LicenseError('no maintenance module'));
        await refuses('MAINTENANCE_NOT_LICENSED');
      });
    }
  });

  describe('start', () => {
    it('starts as the signed-in person with reason and duration', async () => {
      expect(await ask('handleStart', { reason: ' Belt ', expectedDurationMinutes: 240 })).toEqual({
        success: true,
        resourceId: RESOURCE,
        requestId: 8,
      });
      expect(maintenances.startMaintenanceNow).toHaveBeenCalledWith(
        RESOURCE,
        { reason: 'Belt', expectedDurationMinutes: 240 },
        MANAGER,
      );
    });

    it('needs neither reason nor duration', async () => {
      await ask('handleStart', { reason: '' });
      expect(maintenances.startMaintenanceNow).toHaveBeenCalledWith(
        RESOURCE,
        { reason: undefined, expectedDurationMinutes: undefined },
        MANAGER,
      );
    });

    it.each([
      ['INVALID_REASON', { reason: 'x'.repeat(2001) }],
      ['INVALID_REASON', { reason: 5 }],
      ['INVALID_PARAMS', { expectedDurationMinutes: 0 }],
      ['INVALID_PARAMS', { expectedDurationMinutes: 'soon' }],
      ['INVALID_PARAMS', { reportId: -1 }],
    ])('answers %s', async (error, payload) => {
      expect(await ask('handleStart', payload)).toMatchObject({ error });
      changes().forEach((change) => expect(change).not.toHaveBeenCalled());
    });

    it('says that somebody else was faster', async () => {
      maintenances.startMaintenanceNow.mockRejectedValue(new MaintenanceAlreadyActiveError());
      maintenances.getActiveMaintenances.mockResolvedValue([
        maintenance({ createdByUser: { id: 99 }, startTime: new Date() }),
      ]);
      expect(await ask('handleStart', { reason: 'Belt' })).toMatchObject({ error: 'MAINTENANCE_ALREADY_ACTIVE' });
    });

    it('answers the repetition of an own start whose answer was lost with success', async () => {
      maintenances.startMaintenanceNow.mockRejectedValue(new MaintenanceAlreadyActiveError());
      const own = { createdByUser: { id: MANAGER }, startTime: new Date() };
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance(own)]);
      expect(await ask('handleStart', { reason: 'Belt' })).toMatchObject({ success: true });
      // An older one, or one with another reason or duration, is no repetition.
      expect(await ask('handleStart', { reason: 'Other' })).toMatchObject({ error: 'MAINTENANCE_ALREADY_ACTIVE' });
      const longer = { reason: 'Belt', expectedDurationMinutes: 60 };
      expect(await ask('handleStart', longer)).toMatchObject({ error: 'MAINTENANCE_ALREADY_ACTIVE' });
      const endTime = new Date(own.startTime.getTime() + 60 * 60_000);
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance({ ...own, endTime })]);
      expect(await ask('handleStart', longer)).toMatchObject({ success: true });
      own.startTime = new Date(Date.now() - REPEATED_ACTION_WINDOW_MS - 1000);
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance(own)]);
      expect(await ask('handleStart', { reason: 'Belt' })).toMatchObject({ error: 'MAINTENANCE_ALREADY_ACTIVE' });
    });

    it('converts a report, keeping its text unless the person edited it', async () => {
      await ask('handleStart', { reportId: 3, expectedDurationMinutes: 60 });
      expect(requests.resolveRequest).toHaveBeenCalledWith(RESOURCE, 3, MANAGER, 'convert', {
        reason: undefined,
        expectedDurationMinutes: 60,
        onlyWithoutActiveMaintenance: true,
      });
      await ask('handleStart', { reportId: 3, reason: 'Dull blade, order a new one' });
      expect(requests.resolveRequest).toHaveBeenLastCalledWith(
        RESOURCE,
        3,
        MANAGER,
        'convert',
        expect.objectContaining({ reason: 'Dull blade, order a new one' }),
      );
      expect(maintenances.startMaintenanceNow).not.toHaveBeenCalled();
    });

    it('says that the report was handled, but not to the person who just converted it', async () => {
      requests.resolveRequest.mockRejectedValue(new MaintenanceRequestAlreadyResolvedError());
      const converted = {
        resolvedAt: new Date(),
        resultingMaintenance: maintenance({ reason: 'Blade is dull' }),
        resolvedByUser: { id: 99 },
      };
      requests.getRequestById.mockResolvedValue(report(converted));
      expect(await ask('handleStart', { reportId: 3 })).toMatchObject({ error: 'MAINTENANCE_REPORT_RESOLVED' });
      converted.resolvedByUser.id = MANAGER;
      expect(await ask('handleStart', { reportId: 3 })).toMatchObject({ success: true });
      // What was changed since is not in that maintenance.
      for (const change of [{ reason: 'Other' }, { expectedDurationMinutes: 60 }]) {
        const answer = await ask('handleStart', { reportId: 3, ...change });
        expect(answer).toMatchObject({ error: 'MAINTENANCE_REPORT_RESOLVED' });
      }
      // The repetition can also meet the maintenance before the report.
      requests.resolveRequest.mockRejectedValue(new MaintenanceAlreadyActiveError());
      expect(await ask('handleStart', { reportId: 3 })).toMatchObject({ success: true });
      requests.getRequestById.mockResolvedValue(report());
      expect(await ask('handleStart', { reportId: 3 })).toMatchObject({ error: 'MAINTENANCE_ALREADY_ACTIVE' });
    });
  });

  it.each<[keyof AttractapMaintenanceHandler, string]>([
    ['handleStart', 'reportId'],
    ['handleFinish', 'maintenanceId'],
    ['handleReport', 'reportId'],
    ['handleDismissReport', 'reportId'],
    ['handleClearFault', 'faultId'],
  ])('%s refuses an id the database cannot hold', async (method, key) => {
    expect(await ask(method, { [key]: 2 ** 31 })).toMatchObject({ error: 'INVALID_PARAMS' });
    changes().forEach((change) => expect(change).not.toHaveBeenCalled());
  });

  describe('finish', () => {
    it('finishes as the signed-in person and says what still blocks the machine', async () => {
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance({ id: 21 })]);
      health.listForResource.mockResolvedValue([fault(1), fault(2, { status: ResourceHealthStatus.HEALTHY })]);
      expect(await ask('handleFinish', { maintenanceId: 20 })).toEqual({
        success: true,
        resourceId: RESOURCE,
        requestId: 8,
        activeMaintenances: 1,
        remainingFaults: 1,
        firstFault: 'Extraction: No signal',
      });
      expect(maintenances.finishMaintenance).toHaveBeenCalledWith(20, { userId: MANAGER });
    });

    it('does not finish the maintenance of another machine', async () => {
      maintenances.getMaintenanceById.mockResolvedValue(maintenance({ resourceId: 6 }));
      expect(await ask('handleFinish', { maintenanceId: 20 })).toMatchObject({ error: 'MAINTENANCE_ALREADY_FINISHED' });
      expect(maintenances.finishMaintenance).not.toHaveBeenCalled();
    });

    it('says that somebody else finished it, but not to the person who just did', async () => {
      maintenances.finishMaintenance.mockRejectedValue(new MaintenanceAlreadyFinishedError());
      const done = { completedAt: new Date(), completedByUser: { id: 99 } };
      maintenances.getMaintenanceById.mockResolvedValue(maintenance(done));
      expect(await ask('handleFinish', { maintenanceId: 20 })).toMatchObject({ error: 'MAINTENANCE_ALREADY_FINISHED' });
      done.completedByUser.id = MANAGER;
      expect(await ask('handleFinish', { maintenanceId: 20 })).toMatchObject({ success: true });
      done.completedAt = new Date(Date.now() - REPEATED_ACTION_WINDOW_MS - 1000);
      maintenances.getMaintenanceById.mockResolvedValue(maintenance(done));
      expect(await ask('handleFinish', { maintenanceId: 20 })).toMatchObject({ error: 'MAINTENANCE_ALREADY_FINISHED' });
    });
  });

  describe('reports', () => {
    it('lists a page with shortened texts, reporter and time', async () => {
      requests.listRequests.mockResolvedValue({ data: [report({ reason: 'x'.repeat(500) })], total: 9 });
      const answer = await ask('handleReports', { page: 2 });
      expect(requests.listRequests).toHaveBeenCalledWith(RESOURCE, { page: 2, limit: 4 });
      expect(answer).toMatchObject({ success: true, page: 2, total: 9, limit: 4 });
      expect(answer.reports[0]).toMatchObject({
        id: 3,
        reporter: 'Kim Sommer',
        createdAt: '2026-12-12T11:40:00.000Z',
        createdAtUtcOffsetMinutes: 60,
      });
      expect(answer.reports[0].text).toHaveLength(80);
    });

    it('sends one report in full', async () => {
      requests.getRequestById.mockResolvedValue(report({ reason: 'x'.repeat(2000) }));
      expect((await ask('handleReport', { reportId: 3 })).report.text).toHaveLength(2000);
    });

    it.each([
      ['of another machine', { resourceId: 6 }],
      ['somebody resolved', { resolvedAt: new Date() }],
    ])('does not send a report %s', async (_case, overrides) => {
      requests.getRequestById.mockResolvedValue(report(overrides));
      const answer = await ask('handleReport', { reportId: 3 });
      expect(answer).toEqual({ resourceId: RESOURCE, requestId: 8, error: 'MAINTENANCE_REPORT_RESOLVED' });
    });

    it('sends nothing of a report once the person signed out', async () => {
      requests.listRequests.mockImplementation(async () => {
        socket.state.verifiedUserId = null;
        return { data: [report()], total: 1 };
      });
      expect(await ask('handleReports')).toEqual({ success: true, resourceId: RESOURCE, requestId: 8 });
    });

    it('dismisses as the signed-in person and counts what is left', async () => {
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ success: true, openReports: 2 });
      expect(requests.resolveRequest).toHaveBeenCalledWith(RESOURCE, 3, MANAGER, 'dismiss');
    });

    it('answers the repetition of an own dismissal with success, but not of a conversion or an old one', async () => {
      requests.resolveRequest.mockRejectedValue(new MaintenanceRequestAlreadyResolvedError());
      const own = { resolvedAt: new Date(), resolvedByUser: { id: MANAGER } };
      requests.getRequestById.mockResolvedValue(report(own));
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ success: true, openReports: 2 });
      const error = 'MAINTENANCE_REPORT_RESOLVED';
      requests.getRequestById.mockResolvedValue(report({ ...own, resultingMaintenance: maintenance() }));
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ error });
      own.resolvedAt = new Date(Date.now() - REPEATED_ACTION_WINDOW_MS - 1000);
      requests.getRequestById.mockResolvedValue(report(own));
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ error });
    });

    it('says that somebody else handled it, also when the report is gone', async () => {
      requests.resolveRequest.mockRejectedValueOnce(new MaintenanceRequestAlreadyResolvedError());
      requests.getRequestById.mockResolvedValue(report({ resolvedAt: new Date(), resolvedByUser: { id: 99 } }));
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ error: 'MAINTENANCE_REPORT_RESOLVED' });
      requests.resolveRequest.mockRejectedValueOnce(new NotFoundException());
      expect(await ask('handleDismissReport', { reportId: 3 })).toMatchObject({ error: 'MAINTENANCE_REPORT_RESOLVED' });
    });
  });

  describe('faults', () => {
    it('clears one fault without the license, audited with the person', async () => {
      verifyLicense.mockRejectedValue(new LicenseError('no maintenance module'));
      health.listForResource.mockResolvedValueOnce([fault(1), fault(2)]).mockResolvedValue([fault(2)]);
      expect(await ask('handleClearFault', { faultId: 1 })).toMatchObject({ success: true, remainingFaults: 1 });
      expect(health.clearEntry).toHaveBeenCalledWith(RESOURCE, 1, { id: MANAGER, authenticationMethod: null });
    });

    it('names a fault without a reason in the language of the person', async () => {
      health.listForResource.mockResolvedValue([fault(1, { reason: null }), fault(2)]);
      expect(await ask('handleDetails')).toMatchObject({ faults: [{ text: 'Extraction: Störung' }, {}] });
      expect(await ask('handleClearFault', { faultId: 2 })).toMatchObject({ firstFault: 'Extraction: Störung' });
      user.locale = 'en';
      expect(await ask('handleDetails')).toMatchObject({ faults: [{ text: 'Extraction: Unhealthy' }, {}] });
    });

    it.each([
      ['is gone', []],
      ['reported itself healthy', [fault(1, { status: ResourceHealthStatus.HEALTHY })]],
    ])('says when the fault %s', async (_case, entries) => {
      health.listForResource.mockResolvedValue(entries);
      expect(await ask('handleClearFault', { faultId: 1 })).toMatchObject({ error: 'FAULT_NOT_FOUND' });
      expect(health.clearEntry).not.toHaveBeenCalled();
    });
  });

  describe('details', () => {
    it('gives everybody signed in the full reasons in their language, and the faults', async () => {
      managed = new Set();
      const schedule = {
        i18nKey: 'reason.auto.usageHoursHours',
        details: { scheduleName: 'Ölwechsel', duration: 200 },
      };
      maintenances.getActiveMaintenances.mockResolvedValue([
        maintenance({ reason: 'x'.repeat(900), endTime: new Date('2020-01-01T00:00:00Z') }),
        maintenance({ id: 21, reason: JSON.stringify(schedule) }),
      ]);
      health.listForResource.mockResolvedValue([fault(1)]);
      const answer = await ask('handleDetails');
      expect(answer.maintenances[0]).toMatchObject({ id: 20, reason: 'x'.repeat(900), overdue: true });
      expect(answer.maintenances[1]).toMatchObject({
        reason: 'Ölwechsel (200 Stunden Nutzung erreicht)',
        endTime: null,
        overdue: false,
      });
      expect(answer.faults).toEqual([
        {
          id: 1,
          text: 'Extraction: No signal',
          name: 'Extraction',
          reportedAt: '2026-12-12T11:40:00.000Z',
          reportedAtUtcOffsetMinutes: 60,
        },
      ]);
    });

    it('gives the start and the end each the offset of its own day', async () => {
      const startTime = new Date('2026-10-28T10:00:00Z');
      const endTime = new Date('2026-11-04T10:00:00Z');
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance({ startTime, endTime })]);
      expect((await ask('handleDetails')).maintenances[0]).toMatchObject({
        startTimeUtcOffsetMinutes: 120,
        endTimeUtcOffsetMinutes: 60,
      });
    });

    it('refuses without a signed-in card, for a foreign resource and for a disabled person', async () => {
      maintenances.getActiveMaintenances.mockResolvedValue([maintenance()]);
      health.listForResource.mockResolvedValue([fault(1)]);
      // Nothing but the refusal is in the answer.
      const refusal = (error: string) => ({ requestId: 8, error });
      expect(await ask('handleDetails', { resourceId: 6 })).toEqual(refusal('RESOURCE_NOT_ASSOCIATED_WITH_READER'));
      user.isDisabled = true;
      expect(await ask('handleDetails')).toEqual(refusal('USER_NOT_FOUND'));
      socket.state.verifiedUserId = null;
      expect(await ask('handleDetails')).toEqual(refusal('USER_NOT_AUTHENTICATED'));
    });
  });

  it('answers a failure without its text', async () => {
    maintenances.startMaintenanceNow.mockRejectedValue(new Error('database gone'));
    expect(await ask('handleStart')).toEqual({ resourceId: RESOURCE, requestId: 8, error: 'REQUEST_FAILED' });
  });
});

it('does not show a reader the stored identifier of a plugin health entry', () => {
  const fault = { identifier: 'plugin:printers:printer-error', reason: 'Voron: Klipper is shutdown' };
  expect(faultText(fault)).toBe('Voron: Klipper is shutdown');
});
