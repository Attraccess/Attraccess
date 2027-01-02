import { ResourceMaintenanceScheduleTriggerType, UsageDurationUnit } from '@attraccess/application-models';
import { LicenseError } from '../../license/license.service';
import {
  registerMaintenanceScheduleEvaluatorServiceFixture,
  scheduleRecord,
} from './maintenance-schedule-evaluator.service.maintenance-schedule-evaluator-service.test-fixture';
import { ResourceMaintenanceService } from './maintenance.service';

describe('Maintenances while the maintenance module is missing', () => {
  const store = {
    hasActive: jest.fn().mockResolvedValue(true),
    findOverlapping: jest.fn().mockResolvedValue([{ id: 1 }]),
    activeResourceIds: jest.fn().mockResolvedValue(new Set([1])),
    activeOf: jest.fn().mockResolvedValue([{ id: 1 }]),
  };
  const license = { verifyLicense: jest.fn() };
  const service = new ResourceMaintenanceService(
    store as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    license as never,
  );
  const answers = async () => ({
    active: await service.hasActiveMaintenance(1),
    overlapping: (await service.findOverlappingMaintenances(1, new Date(), new Date())).length,
    resources: (await service.getActiveMaintenanceResourceIds([1])).size,
    list: (await service.getActiveMaintenances([1])).length,
  });

  it('blocks and shows nothing', async () => {
    license.verifyLicense.mockRejectedValue(new LicenseError('maintenance is not licensed'));
    expect(await answers()).toEqual({ active: false, overlapping: 0, resources: 0, list: 0 });
  });

  it('applies the stored maintenances again once the module is back', async () => {
    license.verifyLicense.mockResolvedValue(undefined);
    expect(await answers()).toEqual({ active: true, overlapping: 1, resources: 1, list: 1 });
  });

  it('does not take a failed license lookup for a missing module', async () => {
    license.verifyLicense.mockRejectedValue(new Error('database is away'));
    await expect(service.hasActiveMaintenance(1)).rejects.toThrow('database is away');
  });
});

describe('Maintenance schedules while the maintenance module is missing', () => {
  const fixture = registerMaintenanceScheduleEvaluatorServiceFixture();
  const available = () => fixture.maintenanceService.isAvailable as jest.Mock;
  const created = () => fixture.maintenanceService.createMaintenanceFromSchedule as jest.Mock;

  beforeEach(() => {
    // Due for years.
    const due = scheduleRecord({
      id: fixture.scheduleId,
      resourceId: fixture.resourceId,
      triggerType: ResourceMaintenanceScheduleTriggerType.TIME_INTERVAL,
      timeIntervalConfig: { id: 1, scheduleId: fixture.scheduleId, duration: 30, unit: UsageDurationUnit.DAYS },
    });
    fixture.store.listEnabledSchedules.mockResolvedValue([due]);
    fixture.view.enabledSchedules.mockResolvedValue([due]);
  });

  it.each([
    ['the cron run', () => fixture.service.runScheduledEvaluation()],
    ['the evaluation after an event', () => fixture.service.evaluateResource(fixture.resourceId)],
  ])('%s creates nothing, and creates the due maintenance once the module is back', async (_name, run) => {
    available().mockResolvedValue(false);
    await run();
    expect(fixture.store.listEnabledSchedules).not.toHaveBeenCalled();
    expect(fixture.store.inSnapshot).not.toHaveBeenCalled();
    expect(fixture.store.inTransaction).not.toHaveBeenCalled();
    expect(created()).not.toHaveBeenCalled();

    available().mockResolvedValue(true);
    await run();
    expect(created()).toHaveBeenCalledTimes(1);
  });

  it('a failed license lookup creates nothing either', async () => {
    available().mockRejectedValue(new Error('database is away'));
    await expect(fixture.service.evaluateResource(fixture.resourceId)).rejects.toThrow('database is away');
    expect(created()).not.toHaveBeenCalled();
  });
});
