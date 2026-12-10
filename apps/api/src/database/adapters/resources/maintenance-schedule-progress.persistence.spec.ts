import type { DataSource } from 'typeorm';
import {
  Resource,
  ResourceMaintenance,
  ResourceOperatingInterval,
  ResourceUsage,
  User,
} from '@attraccess/database-entities';
import {
  MaintenanceScheduleRecord,
  ResourceMaintenanceScheduleDurationBasis,
  ResourceMaintenanceScheduleTriggerType,
  ResourceType,
  ResourceUsageAction,
  UsageDurationUnit,
} from '@attraccess/application-models';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { unitOfWorkFor } from '../shared-unit-of-work';
import { createOperatingTimelineStore } from '../operating-intervals/typeorm-operating-timeline.store';
import { ResourceOperatingAttributionService } from '../../../resources/operating-intervals/resource-operating-attribution.service';
import { MaintenanceResourceEvaluation } from '../../../resources/maintenances/evaluation/resource-evaluation';
import { loadScheduleProgress } from '../../../resources/maintenances/evaluation/schedule-progress';
import { TypeOrmMaintenanceEvaluationStore } from './maintenance-evaluation-store.adapter';

describe('maintenance schedule progress agrees with the trigger', () => {
  let source: DataSource;
  let store: TypeOrmMaintenanceEvaluationStore;
  let attribution: ResourceOperatingAttributionService;
  let evaluation: MaintenanceResourceEvaluation;
  let resourceId: number;
  let userId: number;

  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

  beforeEach(async () => {
    source = await createTestDataSource();
    store = new TypeOrmMaintenanceEvaluationStore(source, unitOfWorkFor(source));
    attribution = new ResourceOperatingAttributionService(createOperatingTimelineStore(source));
    evaluation = new MaintenanceResourceEvaluation(store, {} as never, attribution, {} as never, () => undefined);
    resourceId = (
      await source
        .getRepository(Resource)
        .save(source.getRepository(Resource).create({ name: 'Laser', type: ResourceType.Machine }))
    ).id;
    await source.query('UPDATE resource SET "createdAt" = $1 WHERE id = $2', [hoursAgo(1000), resourceId]);
    userId = (
      await source
        .getRepository(User)
        .save(source.getRepository(User).create({ username: 'alice', email: 'alice@example.test' }))
    ).id;
    // Maintenance done 100 h ago for schedule 1; one session before it and two (of 3 h each) after it.
    for (const startedHoursAgo of [200, 50, 20]) {
      await source.getRepository(ResourceUsage).save({
        resourceId,
        userId,
        usageAction: ResourceUsageAction.Usage,
        startTime: hoursAgo(startedHoursAgo),
        endTime: hoursAgo(startedHoursAgo - 3),
        isFinalized: true,
      });
    }
  });

  afterEach(async () => {
    await closeTestDataSource(source);
  });

  const schedule = async (values: Partial<MaintenanceScheduleRecord>) => {
    const [{ id }] = await source.query(
      `INSERT INTO resource_maintenance_schedule ("resourceId", "triggerType", enabled) VALUES ($1, $2, true) RETURNING id`,
      [resourceId, values.triggerType],
    );
    await source.getRepository(ResourceMaintenance).save({
      resourceId,
      maintenanceSchedule: { id },
      startTime: hoursAgo(101),
      endTime: hoursAgo(100),
      completedAt: hoursAgo(100),
      reason: null,
    });
    return {
      durationBasis: ResourceMaintenanceScheduleDurationBasis.SESSION_DURATION,
      usageHoursConfig: null,
      usageCountConfig: null,
      timeIntervalConfig: null,
      ...values,
      id,
      resourceId,
    } as MaintenanceScheduleRecord;
  };

  const { USAGE_HOURS, USAGE_COUNT, TIME_INTERVAL } = ResourceMaintenanceScheduleTriggerType;
  const hours = (duration: number) => ({ duration, unit: UsageDurationUnit.HOURS });

  it.each<[string, Partial<MaintenanceScheduleRecord>, number]>([
    ['usage hours below', { triggerType: USAGE_HOURS, usageHoursConfig: hours(8) as never }, 6],
    ['usage hours reached', { triggerType: USAGE_HOURS, usageHoursConfig: hours(6) as never }, 6],
    [
      'operating hours without operating data',
      {
        triggerType: USAGE_HOURS,
        durationBasis: ResourceMaintenanceScheduleDurationBasis.ATTRIBUTABLE_OPERATING_DURATION,
        usageHoursConfig: hours(6) as never,
      },
      0,
    ],
    ['usage count below', { triggerType: USAGE_COUNT, usageCountConfig: { thresholdSessions: 3 } as never }, 2],
    ['usage count reached', { triggerType: USAGE_COUNT, usageCountConfig: { thresholdSessions: 2 } as never }, 2],
    ['time interval below', { triggerType: TIME_INTERVAL, timeIntervalConfig: hours(200) as never }, 100],
    ['time interval reached', { triggerType: TIME_INTERVAL, timeIntervalConfig: hours(90) as never }, 100],
  ])('%s', async (_name, values, current) => {
    const stored = await schedule(values);

    const progress = (await loadScheduleProgress(store, attribution, resourceId, [stored])).get(stored.id);

    expect(progress?.current).toBeCloseTo(current, 2);
    expect((progress?.ratio ?? 0) >= 1).toBe(await evaluation.shouldTrigger(stored, resourceId));
  });

  it.each<[string, number, boolean]>([
    ['reached', 2, true],
    ['below, although the sessions alone would reach it', 3, false],
  ])(
    'counts operating time since the last maintenance, not session time: %s',
    async (_name, thresholdHours, triggers) => {
      // 10 h of operation before the maintenance 100 h ago, 2 h after it, against 6 h of sessions after it.
      const end = Date.now();
      const interval = (fromHoursAgo: number, toHoursAgo: number) => ({
        resourceId,
        startTime: new Date(end - fromHoursAgo * 3_600_000),
        endTime: new Date(end - toHoursAgo * 3_600_000),
      });
      await source
        .getRepository(ResourceOperatingInterval)
        .save([interval(160, 150), interval(40, 39), interval(10, 9)]);
      const stored = await schedule({
        triggerType: USAGE_HOURS,
        durationBasis: ResourceMaintenanceScheduleDurationBasis.ATTRIBUTABLE_OPERATING_DURATION,
        usageHoursConfig: hours(thresholdHours) as never,
      });

      const progress = (await loadScheduleProgress(store, attribution, resourceId, [stored])).get(stored.id);

      expect(progress?.current).toBeCloseTo(2, 2);
      expect((progress?.ratio ?? 0) >= 1).toBe(triggers);
      expect(await evaluation.shouldTrigger(stored, resourceId)).toBe(triggers);
    },
  );
});
