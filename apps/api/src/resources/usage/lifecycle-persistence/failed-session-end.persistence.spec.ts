// Ending a session whose device does not do its part (ATT-1760), on a real database with the real maintenances.
import {
  Resource,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  ResourceUsage,
  ResourceUsageLifecycleAttempt,
} from '@attraccess/database-entities';
import {
  EndedDespiteDevice,
  FailedSessionEndAction,
  ProjectChangeMode,
  type UsageSessionUser,
} from '@attraccess/application-models';
import { TypeOrmMaintenanceRequestStore } from '../../../database/adapters/resources/maintenance-request-store.adapter';
import { TypeOrmResourceMaintenanceStore } from '../../../database/adapters/resources/maintenance-store.adapter';
import { unitOfWorkFor } from '../../../database/adapters/shared-unit-of-work';
import {
  closeLifecycleFixture,
  resetTestFixture,
} from '../../../database/adapters/usage/lifecycle-fixtures/setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from '../../../database/adapters/usage/lifecycle-fixtures/state.test-fixture';
import { usagePersistenceFor } from '../../../database/adapters/usage/usage-persistence.test-fixture';
import { ExternalEffectFailureError } from '../../flows/errors/external-effect-failure.error';
import { FlowExecutionError } from '../../flows/errors/flow-execution.error';
import { MaintenanceRequestService } from '../../maintenances/maintenance-request.service';
import { ResourceMaintenanceService } from '../../maintenances/maintenance.service';
import { SessionEndFailedError } from '../errors/session-end-failed.error';
import { NotAllowedToForceEndError } from '../errors/not-allowed-to-force-end.error';
import { FailedSessionEnds } from '../sessions/failed-session-ends';
import { usageInternals } from '../sessions/fixtures/compose.test-fixture';

jest.setTimeout(60_000);

describe('Ending a session whose device does not answer (persistence)', () => {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  let license: { verifyLicense: jest.Mock };
  let requests: MaintenanceRequestService;
  let owner: UsageSessionUser;
  let manager: UsageSessionUser;

  const sessions = () => scope.source.getRepository(ResourceUsage);
  const setAction = (failedSessionEndAction: FailedSessionEndAction) =>
    scope.source.getRepository(Resource).update(1, { failedSessionEndAction });
  const maintenances = () =>
    scope.source.getRepository(ResourceMaintenance).find({ relations: { createdByUser: true }, order: { id: 'ASC' } });
  const maintenanceRequests = () =>
    scope.source.getRepository(ResourceMaintenanceRequest).find({ relations: { createdByUser: true } });
  const attempts = () => scope.source.getRepository(ResourceUsageLifecycleAttempt).count();
  const failedEnds = async (id: number) =>
    (await sessions().findOneOrFail({ where: { id }, select: { id: true, failedEndCount: true } })).failedEndCount;
  const endedAudits = () =>
    (Reflect.get(usageInternals(scope.usage).ends, 'audit') as { record: jest.Mock }).record.mock.calls
      .map(([event]) => event)
      .filter((event) => event.action === 'usage_session.ended');
  const endBy = (user: UsageSessionUser, dto = {}, options = {}) => scope.usage.endSession(1, user, dto, options);

  /** What a restart of the server leaves of the counting: only the database. */
  const composeFailedEnds = () => {
    const unitOfWork = unitOfWorkFor(scope.source);
    const maintenanceService = new ResourceMaintenanceService(
      new TypeOrmResourceMaintenanceStore(scope.source, unitOfWork),
      scope.events,
      { resourceMaintenanceTotal: { inc: jest.fn() } } as never,
      {} as never,
      unitOfWork,
    );
    requests = new MaintenanceRequestService(
      new TypeOrmMaintenanceRequestStore(scope.source, unitOfWork),
      scope.events,
      maintenanceService,
      unitOfWork,
    );
    const { endFailures } = usagePersistenceFor({ usage: sessions() });
    Object.assign(usageInternals(scope.usage).ends, {
      failedEnds: new FailedSessionEnds(endFailures, license as never, maintenanceService, requests),
    });
  };

  const unreachable = () => new ExternalEffectFailureError('offline', new Error('offline'), 'transport-dispatch');

  beforeEach(async () => {
    await resetTestFixture(scope);
    license = { verifyLicense: jest.fn().mockResolvedValue(undefined) };
    composeFailedEnds();
    const [first, second] = scope.users;
    owner = { ...first, effectivePermissions: new Set<string>() } as never;
    manager = { ...second, effectivePermissions: new Set(['resources.update']) } as never;
    scope.flow.runFlow.mockImplementation(async () => {
      throw unreachable();
    });
  });
  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  it('keeps the session running after the first failed try and says what the person may do', async () => {
    const { id } = await scope.seedActiveSession();

    const error = await endBy(owner).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(SessionEndFailedError);
    expect((error as SessionEndFailedError).getResponse()).toMatchObject({
      statusCode: 503,
      code: 'DEVICE_ACTION_FAILED',
      failureKind: 'transport-dispatch',
      usageId: id,
      canForceEnd: false,
    });
    expect(await sessions().findOneByOrFail({ id })).toMatchObject({ endTime: null });
    expect(await failedEnds(id)).toBe(1);
    expect(await attempts()).toBe(0);
    expect(scope.billing.chargeForResourceUsage).not.toHaveBeenCalled();
    expect(await maintenanceRequests()).toEqual([]);
  });

  it('ends the session on the second failed try and files a request in the language of who ended it', async () => {
    const { id } = await scope.seedActiveSession();
    await expect(endBy(manager, { usageId: id })).rejects.toBeInstanceOf(SessionEndFailedError);
    composeFailedEnds();

    const ended = await endBy({ ...owner, locale: 'de' });

    expect(ended).toMatchObject({ id, endedDespite: EndedDespiteDevice.MAINTENANCE_REQUESTED });
    expect((await sessions().findOneByOrFail({ id })).endTime).toBeInstanceOf(Date);
    expect(scope.billing.chargeForResourceUsage).toHaveBeenCalledTimes(1);
    const [request, ...others] = await maintenanceRequests();
    expect(others).toEqual([]);
    expect(request).toMatchObject({ createdByUser: { id: owner.id } });
    expect(request.reason).toContain('möglicherweise noch eingeschaltet');
    expect(await maintenances()).toEqual([]);
    expect(endedAudits()).toEqual([
      expect.objectContaining({
        details: { usageId: id, usageUserId: owner.id, endedDespite: 'maintenance-requested' },
      }),
    ]);
  });

  it('starts a maintenance without an end, and no second one while one is active', async () => {
    await setAction(FailedSessionEndAction.START_MAINTENANCE);
    await scope.seedActiveSession();
    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    expect(await endBy(owner)).toMatchObject({ endedDespite: EndedDespiteDevice.MAINTENANCE_STARTED });
    expect(await maintenances()).toEqual([
      expect.objectContaining({ endTime: null, completedAt: null, createdByUser: expect.objectContaining({ id: 1 }) }),
    ]);

    await scope.seedActiveSession();
    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    expect(await endBy(owner)).toMatchObject({ endedDespite: EndedDespiteDevice.MAINTENANCE_ACTIVE });
    expect(await maintenances()).toHaveLength(1);
  });

  it.each([
    ['the setting is off', FailedSessionEndAction.KEEP_RUNNING, true],
    ['the maintenance license is missing', FailedSessionEndAction.START_MAINTENANCE, false],
  ])('keeps the session running however often it fails when %s', async (_why, action, licensed) => {
    await setAction(action);
    if (!licensed) license.verifyLicense.mockRejectedValue(new Error('not licensed'));
    const { id } = await scope.seedActiveSession();

    for (let tries = 0; tries < 3; tries++) {
      await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    }

    expect(await failedEnds(id)).toBe(3);
    expect(await maintenances()).toEqual([]);
    scope.flow.runFlow.mockResolvedValue([]);
    expect(await endBy(owner)).not.toHaveProperty('endedDespite');
  });

  it('never counts or overrides a refusal built into the flow', async () => {
    const { id } = await scope.seedActiveSession();
    scope.flow.runFlow.mockRejectedValue(new FlowExecutionError('Close the door'));

    for (let tries = 0; tries < 3; tries++)
      await expect(endBy(manager, { usageId: id, force: true })).rejects.toThrow();

    expect(await failedEnds(id)).toBe(0);
    expect((await sessions().findOneByOrFail({ id })).endTime).toBeNull();
  });

  it('lets only people who manage the machine force the end, without any maintenance', async () => {
    const { id } = await scope.seedActiveSession();
    await expect(endBy(owner, { force: true })).rejects.toBeInstanceOf(NotAllowedToForceEndError);
    expect(scope.flow.runFlow).not.toHaveBeenCalled();
    license.verifyLicense.mockRejectedValue(new Error('not licensed'));

    expect(await endBy(manager, { usageId: id, force: true })).toMatchObject({
      endedDespite: EndedDespiteDevice.FORCED,
    });

    expect(scope.flow.runFlow).toHaveBeenCalledTimes(1);
    expect(await maintenances()).toEqual([]);
    expect(await maintenanceRequests()).toEqual([]);
    expect(endedAudits()[0].details).toMatchObject({ endedDespite: 'forced' });
  });

  it('does not call an end forced whose device answered', async () => {
    const { id } = await scope.seedActiveSession();
    scope.flow.runFlow.mockResolvedValue([]);
    expect(await endBy(manager, { usageId: id, force: true })).not.toHaveProperty('endedDespite');
    expect(endedAudits()[0].details).not.toHaveProperty('endedDespite');
  });

  it('ends the session although the request cannot be filed, and bills it once', async () => {
    const { id } = await scope.seedActiveSession();
    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    await scope.installTrigger({
      name: 'refuse_requests',
      table: 'resource_maintenance_request',
      event: 'INSERT',
      body: `RAISE EXCEPTION 'no requests today';`,
    });

    expect(await endBy(owner)).toMatchObject({ endedDespite: EndedDespiteDevice.MAINTENANCE_REQUEST_FAILED });

    expect((await sessions().findOneByOrFail({ id })).endTime).toBeInstanceOf(Date);
    const { transactions } = await scope.publishedState();
    expect(transactions).toEqual([expect.objectContaining({ resourceUsageId: id, amount: -23 })]);
    expect(endedAudits().at(-1).details).toMatchObject({ endedDespite: 'maintenance-request-failed' });
  });

  it('counts the tries of the automatic end and names nobody as the creator', async () => {
    const { id } = await scope.seedActiveSession();
    await sessions().update(id, { autoEndAt: new Date(Date.now() - 1_000) });

    await expect(scope.usage.endSessionAutomatically(1, id)).rejects.toMatchObject({
      details: { canForceEnd: false },
    });
    expect(await scope.usage.endSessionAutomatically(1, id)).toMatchObject({
      endedDespite: EndedDespiteDevice.MAINTENANCE_REQUESTED,
    });

    expect(await maintenanceRequests()).toEqual([expect.objectContaining({ createdByUser: null })]);
  });

  it('names nobody as the creator of a maintenance after a flow ended the session', async () => {
    await setAction(FailedSessionEndAction.START_MAINTENANCE);
    await scope.seedActiveSession();
    const byFlow = () => scope.usage.endSessionsOfTarget(1, { kind: 'all' }, 'by a flow');

    await expect(byFlow()).rejects.toBeInstanceOf(SessionEndFailedError);
    await byFlow();

    expect(await maintenances()).toEqual([expect.objectContaining({ createdByUser: null })]);
  });

  it('keeps the count when the project of the session is switched', async () => {
    const { id } = await scope.seedActiveSession();
    await expect(endBy(owner)).rejects.toBeInstanceOf(SessionEndFailedError);
    await scope.source.query(`INSERT INTO "project" ("id", "name", "userId") VALUES (5, 'Shelf', $1)`, [owner.id]);
    scope.flow.runFlow.mockResolvedValueOnce([]);
    const continued = await scope.usage.switchSessionProject(1, owner, {
      usageId: id,
      projectId: 5,
      mode: ProjectChangeMode.SPLIT,
    } as never);

    expect(await failedEnds(continued.id)).toBe(1);
    expect(await endBy(owner)).toMatchObject({
      id: continued.id,
      endedDespite: EndedDespiteDevice.MAINTENANCE_REQUESTED,
    });
  });

  it('counts two people trying at the same time without ending twice', async () => {
    const { id } = await scope.seedActiveSession();

    const results = await Promise.allSettled([endBy(owner), endBy(manager, { usageId: id })]);

    const ended = results.filter((result) => result.status === 'fulfilled');
    const failures = results.filter(
      (result) => result.status === 'rejected' && result.reason instanceof SessionEndFailedError,
    );
    // Whoever came second either met the running try or was the second failed one.
    expect(await maintenanceRequests()).toHaveLength(ended.length);
    expect(failures).toHaveLength(1);
    expect(await attempts()).toBe(0);
  });
});
