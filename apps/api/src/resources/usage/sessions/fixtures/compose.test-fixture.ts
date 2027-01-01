import { UsageAccessCache } from '../../authorization/usage-access-cache';
import { UsageAccessRules } from '../../authorization/usage-access-rules';
import { UsageResourceGate } from '../../authorization/usage-resource-gate';
import { UsageLifecycle } from '../../lifecycle/usage-lifecycle';
import { FailedSessionEnds } from '../failed-session-ends';
import { ResourceUsageService } from '../resource-usage.service';
import { SessionChangeTurns } from '../session-change-turns';
import { UsageDoorActions } from '../usage-door-actions';
import { UsageSessionEnds } from '../usage-session-ends';
import { UsageSessionNotifications } from '../usage-session-notifications';
import { UsageSessionProjectChanges } from '../usage-session-project-changes';
import { UsageSessionProjectReassign } from '../usage-session-project-reassign';
import { UsageSessionProjectSwitch } from '../usage-session-project-switch';
import { UsageSessionRecords } from '../usage-session-records';
import { UsageSessionStartPreparation } from '../usage-session-start-preparation';
import { UsageSessionStarts } from '../usage-session-starts';
import { UsageSessionExtensions } from '../../session-duration/usage-session-extensions';
import { InMemoryDesiredStateStore } from '../../../../devices/testing/desired-state-store.test-fixture';
import { licenseStub } from '../../../../license/license-stub.test-fixture';
import { usagePersistenceFor } from '../../../../database/adapters/usage/usage-persistence.test-fixture';

/**
 * Builds ResourceUsageService and its collaborators without Nest, taking the dependencies in the order the
 * service's constructor took them before it was split into collaborators.
 */
/** No flow of these machines locks an iPad. */
export const noIpads = { find: async () => [], lockUnreached: async () => undefined };

export function composeResourceUsageService(
  _resourceRepository: unknown,
  resourceUsageRepository: unknown,
  _userRepository: unknown,
  resourceIntroductionService: unknown,
  resourceIntroducersService: unknown,
  resourceGroupsIntroductionsService: unknown,
  resourceGroupsService: unknown,
  resourceRetrainingService: unknown,
  resourceMaintenanceService: unknown,
  eventEmitter: unknown,
  billingService: unknown,
  operatingAttributionService: unknown,
  flowExecutorService: unknown,
  projectsService: unknown,
  resourceFormsService: unknown,
  metricsService: unknown,
  resourceHealthService: unknown,
  pluginEvents: unknown,
  rbacService: unknown,
  audit: unknown,
  valkeyClient: unknown,
  metering?: unknown,
  license: unknown = licenseStub().service,
  maintenanceRequests?: unknown,
): ResourceUsageService {
  const { unitOfWork, store, deadlines, endFailures } = usagePersistenceFor({ usage: resourceUsageRepository });
  const turns = new SessionChangeTurns(store, valkeyClient as never);
  const rules = new UsageAccessRules(
    resourceIntroductionService as never,
    resourceIntroducersService as never,
    resourceGroupsService as never,
    resourceGroupsIntroductionsService as never,
    resourceRetrainingService as never,
  );
  const access = new UsageAccessCache(
    rules,
    resourceRetrainingService as never,
    metricsService as never,
    rbacService as never,
    eventEmitter as never,
    valkeyClient as never,
  );
  const gate = new UsageResourceGate(
    store,
    resourceMaintenanceService as never,
    resourceHealthService as never,
    resourceIntroducersService as never,
    rbacService as never,
    access,
  );
  const lifecycle = new UsageLifecycle(
    store,
    unitOfWork,
    eventEmitter as never,
    billingService as never,
    turns,
    operatingAttributionService as never,
    flowExecutorService as never,
    new InMemoryDesiredStateStore(),
    license as never,
    metering as never,
  );
  const records = new UsageSessionRecords(store, projectsService as never, eventEmitter as never);
  const notifications = new UsageSessionNotifications(
    store,
    eventEmitter as never,
    billingService as never,
    metricsService as never,
    pluginEvents as never,
    flowExecutorService as never,
  );
  const doors = new UsageDoorActions(store, gate, notifications);
  const preparation = new UsageSessionStartPreparation(
    lifecycle,
    store,
    gate,
    access,
    records,
    billingService as never,
    projectsService as never,
    resourceFormsService as never,
  );
  const ends = new UsageSessionEnds(
    lifecycle,
    records,
    gate,
    turns,
    resourceFormsService as never,
    audit as never,
    notifications,
    deadlines,
    new FailedSessionEnds(
      endFailures,
      license as never,
      resourceMaintenanceService as never,
      maintenanceRequests as never,
      noIpads as never,
    ),
  );
  const starts = new UsageSessionStarts(
    lifecycle,
    preparation,
    gate,
    ends,
    billingService as never,
    audit as never,
    notifications,
  );
  const extensions = new UsageSessionExtensions(
    lifecycle,
    gate,
    ends,
    eventEmitter as never,
    deadlines,
    audit as never,
  );
  const projectChanges = new UsageSessionProjectChanges(lifecycle, ends, records, projectsService as never);
  const projectSwitch = new UsageSessionProjectSwitch(
    lifecycle,
    projectChanges,
    billingService as never,
    resourceFormsService as never,
    audit as never,
    notifications,
  );
  return new ResourceUsageService(
    lifecycle,
    access,
    gate,
    records,
    doors,
    preparation,
    starts,
    ends,
    extensions,
    projectSwitch,
    new UsageSessionProjectReassign(
      lifecycle,
      projectChanges,
      resourceFormsService as never,
      audit as never,
      notifications,
    ),
    projectChanges,
  );
}

/** The collaborators behind a ResourceUsageService, for tests that reach into the one owning some state. */
export function usageInternals(service: ResourceUsageService) {
  const ends = Reflect.get(service, 'ends') as UsageSessionEnds;
  return {
    lifecycle: Reflect.get(service, 'lifecycle') as UsageLifecycle,
    access: Reflect.get(service, 'access') as UsageAccessCache,
    gate: Reflect.get(service, 'gate') as UsageResourceGate,
    records: Reflect.get(service, 'records') as UsageSessionRecords,
    preparation: Reflect.get(service, 'preparation') as UsageSessionStartPreparation,
    starts: Reflect.get(service, 'starts') as UsageSessionStarts,
    extensions: Reflect.get(service, 'extensions') as UsageSessionExtensions,
    projectSwitch: Reflect.get(service, 'projectSwitch') as UsageSessionProjectSwitch,
    projectReassign: Reflect.get(service, 'projectReassign') as UsageSessionProjectReassign,
    projectChanges: Reflect.get(service, 'projectChanges') as UsageSessionProjectChanges,
    ends,
    turns: Reflect.get(ends, 'turns') as SessionChangeTurns,
  };
}

/**
 * A second API instance on the same database: its own session-change turns (set up by `setUp`), everything else
 * shared with `service`.
 */
export function forkUsageInstance(service: ResourceUsageService, setUp: (turns: SessionChangeTurns) => void) {
  const parts = usageInternals(service);
  const fork = <T extends object>(base: T, own: Record<string, unknown>) =>
    Object.assign(Object.create(base), own) as T;
  const turns = fork(parts.turns, {});
  setUp(turns);
  const lifecycle = fork(parts.lifecycle, { turns });
  const ends = fork(parts.ends, { turns, lifecycle });
  const preparation = fork(parts.preparation, { lifecycle });
  const starts = fork(parts.starts, { lifecycle, preparation, ends });
  const extensions = fork(parts.extensions, { lifecycle, ends });
  const projectSwitch = fork(parts.projectSwitch, { lifecycle, ends });
  const projectReassign = fork(parts.projectReassign, { lifecycle, ends });
  return fork(service, { lifecycle, preparation, starts, ends, extensions, projectSwitch, projectReassign });
}
