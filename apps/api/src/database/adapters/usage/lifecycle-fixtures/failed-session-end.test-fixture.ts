import {
  Resource,
  ResourceMaintenance,
  ResourceMaintenanceRequest,
  ResourceUsage,
  ResourceUsageLifecycleAttempt,
} from '@attraccess/database-entities';
import type { FailedSessionEndAction, UsageSessionUser } from '@attraccess/application-models';
import { TypeOrmMaintenanceRequestStore } from '../../resources/maintenance-request-store.adapter';
import { TypeOrmResourceMaintenanceStore } from '../../resources/maintenance-store.adapter';
import { unitOfWorkFor } from '../../shared-unit-of-work';
import { closeLifecycleFixture, resetTestFixture } from './setup.test-fixture';
import { createUsageLifecyclePersistenceAroundExternalFlowsFixture } from './state.test-fixture';
import { usagePersistenceFor } from '../usage-persistence.test-fixture';
import { ExternalEffectFailureError } from '../../../../resources/flows/errors/external-effect-failure.error';
import { licenseStub } from '../../../../license/license-stub.test-fixture';
import { MaintenanceRequestService } from '../../../../resources/maintenances/maintenance-request.service';
import { ResourceMaintenanceService } from '../../../../resources/maintenances/maintenance.service';
import { FailedSessionEnds } from '../../../../resources/usage/sessions/failed-session-ends';
import { usageInternals } from '../../../../resources/usage/sessions/fixtures/compose.test-fixture';

/** A machine whose device never answers, on a real database with the real maintenances (ATT-1760). */
export function registerFailedSessionEndFixture() {
  const scope = createUsageLifecyclePersistenceAroundExternalFlowsFixture();
  const license = { verifyLicense: jest.fn() };
  const ipadLocks = { find: jest.fn(), lockUnreached: jest.fn() };
  // Filled anew before each test, so that specs can take them apart once.
  const owner = {} as UsageSessionUser & { effectivePermissions: Set<string> };
  const manager = {} as typeof owner;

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
  const audit = () => Reflect.get(usageInternals(scope.usage).ends, 'audit') as { record: jest.Mock };
  const endedAudits = () =>
    audit()
      .record.mock.calls.map(([event]) => event)
      .filter((event) => event.action === 'usage_session.ended');
  const endBy = (user: UsageSessionUser, dto = {}, options = {}) => scope.usage.endSession(1, user, dto, options);
  const unreachable = () => new ExternalEffectFailureError('offline', new Error('offline'), 'transport-dispatch');

  /** What a restart of the server leaves of the counting: only the database. */
  const composeFailedEnds = () => {
    const unitOfWork = unitOfWorkFor(scope.source);
    const maintenanceService = new ResourceMaintenanceService(
      new TypeOrmResourceMaintenanceStore(scope.source, unitOfWork),
      scope.events,
      { resourceMaintenanceTotal: { inc: jest.fn() } } as never,
      {} as never,
      unitOfWork,
      licenseStub().service,
    );
    const requests = new MaintenanceRequestService(
      new TypeOrmMaintenanceRequestStore(scope.source, unitOfWork),
      scope.events,
      maintenanceService,
      unitOfWork,
    );
    const { endFailures } = usagePersistenceFor({ usage: sessions() });
    Object.assign(usageInternals(scope.usage).ends, {
      failedEnds: new FailedSessionEnds(
        endFailures,
        license as never,
        maintenanceService,
        requests,
        ipadLocks as never,
      ),
    });
  };

  beforeEach(async () => {
    await resetTestFixture(scope);
    license.verifyLicense.mockReset().mockResolvedValue(undefined);
    ipadLocks.find.mockReset().mockResolvedValue([]);
    ipadLocks.lockUnreached.mockReset().mockResolvedValue(undefined);
    composeFailedEnds();
    const [first, second] = scope.users;
    Object.assign(owner, first, { effectivePermissions: new Set() });
    Object.assign(manager, second, { effectivePermissions: new Set(['resources.update']) });
    scope.flow.runFlow.mockImplementation(async () => {
      throw unreachable();
    });
  });
  afterEach(async () => {
    await closeLifecycleFixture(scope);
    jest.restoreAllMocks();
  });

  return {
    scope,
    license,
    ipadLocks,
    owner,
    manager,
    sessions,
    setAction,
    maintenances,
    maintenanceRequests,
    attempts,
    failedEnds,
    audit,
    endedAudits,
    endBy,
    unreachable,
    composeFailedEnds,
  };
}
