import type { DataSource } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Resource, ResourceMaintenance, ResourceMaintenanceRequest, User } from '@attraccess/database-entities';
import { MaintenanceRequestStatus, ResourceType } from '@attraccess/application-models';
import { TypeOrmMaintenanceRequestStore } from '../../database/adapters/resources/maintenance-request-store.adapter';
import { TypeOrmResourceMaintenanceStore } from '../../database/adapters/resources/maintenance-store.adapter';
import { unitOfWorkFor } from '../../database/adapters/shared-unit-of-work';
import { licenseStub } from '../../license/license-stub.test-fixture';
import { closeTestDataSource, createTestDataSource } from '../../test-utils/test-database';
import { ResolveMaintenanceRequestAction } from './dtos/resolve-maintenance-request.dto';
import { MaintenanceAlreadyActiveError } from './errors/maintenance-already-active.error';
import { MaintenanceRequestAlreadyResolvedError } from './errors/maintenance-request-already-resolved.error';
import { ResourceMaintenanceChangedEvent } from './events/resource-maintenance-changed.event';
import { MaintenanceRequestService } from './maintenance-request.service';
import { ResourceMaintenanceService } from './maintenance.service';

describe('Starting a maintenance now (PostgreSQL)', () => {
  let source: DataSource;
  let maintenances: ResourceMaintenanceService;
  let requests: MaintenanceRequestService;
  let resourceId: number;
  let userId: number;
  let created: number[];

  beforeEach(async () => {
    source = await createTestDataSource();
    resourceId = (await source.getRepository(Resource).save({ name: 'Laser', type: ResourceType.Machine })).id;
    userId = (await source.getRepository(User).save({ username: 'anna', email: 'anna@example.test' })).id;
    const events = new EventEmitter2();
    created = [];
    events.on(ResourceMaintenanceChangedEvent.EVENT_NAME, (event: ResourceMaintenanceChangedEvent) =>
      created.push(event.maintenanceId),
    );
    const unitOfWork = unitOfWorkFor(source);
    maintenances = new ResourceMaintenanceService(
      new TypeOrmResourceMaintenanceStore(source, unitOfWork),
      events,
      { resourceMaintenanceTotal: { inc: jest.fn() } } as never,
      {} as never,
      unitOfWork,
      licenseStub().service,
    );
    requests = new MaintenanceRequestService(
      new TypeOrmMaintenanceRequestStore(source, unitOfWork),
      events,
      maintenances,
      unitOfWork,
    );
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  const rows = () => source.getRepository(ResourceMaintenance).find({ order: { id: 'ASC' } });
  const convert = (requestId: number, options = {}) =>
    requests.resolveRequest(resourceId, requestId, userId, ResolveMaintenanceRequestAction.CONVERT, {
      onlyWithoutActiveMaintenance: true,
      ...options,
    });
  const refusals = (results: PromiseSettledResult<unknown>[]) =>
    results.filter((result) => result.status === 'rejected').map((result) => (result as PromiseRejectedResult).reason);

  it('stores the person, the reason and the end calculated from the duration', async () => {
    const started = await maintenances.startMaintenanceNow(
      resourceId,
      { reason: 'Belt', expectedDurationMinutes: 240 },
      userId,
    );
    expect(started).toMatchObject({ reason: 'Belt', createdByUser: { id: userId } });
    expect(started.endTime.getTime() - started.startTime.getTime()).toBe(240 * 60_000);
    expect(created).toEqual([started.id]);
  });

  it('creates one maintenance from simultaneous starts', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => maintenances.startMaintenanceNow(resourceId, {}, userId)),
    );
    const refused = refusals(results);
    expect(refused).toHaveLength(4);
    refused.forEach((error) => expect(error).toBeInstanceOf(MaintenanceAlreadyActiveError));
    expect(await rows()).toHaveLength(1);
    expect(created).toHaveLength(1);
  });

  it('creates one maintenance from simultaneous conversions, and leaves the refused reports open', async () => {
    const first = await requests.createRequest(resourceId, userId, 'Grinding noise');
    const second = await requests.createRequest(resourceId, userId, 'Smoke');
    const results = await Promise.allSettled([convert(first.id), convert(first.id), convert(second.id)]);

    expect(refusals(results)).toHaveLength(2);
    expect(await rows()).toHaveLength(1);
    const reports = await source.getRepository(ResourceMaintenanceRequest).find();
    expect(reports.map((report) => report.status).sort()).toEqual(
      [MaintenanceRequestStatus.OPEN, MaintenanceRequestStatus.RESOLVED].sort(),
    );
    expect((await requests.getOpenRequests([resourceId])).get(resourceId)).toMatchObject({ count: 1 });
  });

  it('keeps the full text of a long report and takes the expected duration', async () => {
    const report = await requests.createRequest(resourceId, userId, 'x'.repeat(2000));
    const resolved = await convert(report.id, { expectedDurationMinutes: 60 });
    expect(resolved).toMatchObject({ status: MaintenanceRequestStatus.RESOLVED, resolvedByUser: { id: userId } });
    const [maintenance] = await rows();
    expect(maintenance.reason).toHaveLength(2000);
    expect(maintenance.endTime.getTime() - maintenance.startTime.getTime()).toBe(60 * 60_000);
  });

  it('rolls the maintenance back when the report was dismissed while it was converted', async () => {
    const report = await requests.createRequest(resourceId, userId, 'Grinding noise');
    const original = maintenances.createMaintenance.bind(maintenances);
    jest.spyOn(maintenances, 'createMaintenance').mockImplementation(async (...args) => {
      const made = await original(...args);
      await requests.resolveRequest(resourceId, report.id, userId, ResolveMaintenanceRequestAction.DISMISS);
      return made;
    });

    await expect(convert(report.id)).rejects.toBeInstanceOf(MaintenanceRequestAlreadyResolvedError);
    expect(await rows()).toEqual([]);
    expect(created).toEqual([]);
  });
});
