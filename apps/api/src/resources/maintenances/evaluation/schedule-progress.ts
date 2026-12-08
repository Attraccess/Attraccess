import {
  MaintenanceScheduleRecord,
  ResourceMaintenanceScheduleDurationBasis,
  ResourceMaintenanceScheduleTriggerType,
  UsageDurationUnit,
} from '@attraccess/application-models';
import type {
  ResourceDurations,
  ResourceOperatingAttributionService,
} from '../../operating-intervals/resource-operating-attribution.service';
import type { MaintenanceEvaluationStore } from '../maintenance-evaluation-store.port';

export const SCHEDULE_PROGRESS_UNITS = ['minutes', 'hours', 'days', 'sessions'] as const;
export type ScheduleProgressUnit = (typeof SCHEDULE_PROGRESS_UNITS)[number];

/** How far a schedule is into its current cycle, in the unit its threshold is configured in. */
export interface ScheduleProgress {
  current: number;
  threshold: number;
  unit: ScheduleProgressUnit;
  /** `current / threshold`; the schedule is due from 1. */
  ratio: number;
  /** TIME_INTERVAL only: when the interval has passed. */
  dueAt?: Date;
}

/** What a schedule has counted since its baseline, and what it triggers at. */
interface ThresholdMeasure {
  /** Milliseconds, or sessions. */
  current: number;
  threshold: number;
  unit: ScheduleProgressUnit;
  /** The size of one `unit` in the measure of `current`. */
  unitSize: number;
}

const DURATION_UNITS: Record<UsageDurationUnit, { unit: ScheduleProgressUnit; ms: number }> = {
  [UsageDurationUnit.MINUTES]: { unit: 'minutes', ms: 60_000 },
  [UsageDurationUnit.HOURS]: { unit: 'hours', ms: 60 * 60_000 },
  [UsageDurationUnit.DAYS]: { unit: 'days', ms: 24 * 60 * 60_000 },
};

function durationMeasure(config: { duration: number; unit: UsageDurationUnit }, currentMs: number): ThresholdMeasure {
  const { unit, ms } = DURATION_UNITS[config.unit] ?? DURATION_UNITS[UsageDurationUnit.MINUTES];
  return { current: currentMs, threshold: config.duration * ms, unit, unitSize: ms };
}

/**
 * The one comparison behind the trigger decision and the displayed progress. Null for a schedule without the
 * configuration of its trigger type, which never triggers.
 */
export function measureThreshold(
  schedule: MaintenanceScheduleRecord,
  baseline: Date,
  now: Date,
  durationMs: number,
  usageCount: number,
): ThresholdMeasure | null {
  switch (schedule.triggerType) {
    case ResourceMaintenanceScheduleTriggerType.USAGE_HOURS:
      return schedule.usageHoursConfig ? durationMeasure(schedule.usageHoursConfig, durationMs) : null;
    case ResourceMaintenanceScheduleTriggerType.USAGE_COUNT: {
      const config = schedule.usageCountConfig;
      return config
        ? { current: usageCount, threshold: config.thresholdSessions, unit: 'sessions', unitSize: 1 }
        : null;
    }
    case ResourceMaintenanceScheduleTriggerType.TIME_INTERVAL:
      return schedule.timeIntervalConfig
        ? durationMeasure(schedule.timeIntervalConfig, now.getTime() - baseline.getTime())
        : null;
    default:
      return null;
  }
}

/** The duration a USAGE_HOURS schedule counts, following its duration basis. */
export function selectedDuration(schedule: MaintenanceScheduleRecord, durations?: ResourceDurations): number {
  return schedule.durationBasis === ResourceMaintenanceScheduleDurationBasis.ATTRIBUTABLE_OPERATING_DURATION
    ? (durations?.operatingDurationMs ?? 0)
    : (durations?.sessionDurationMs ?? 0);
}

export function toScheduleProgress(
  schedule: MaintenanceScheduleRecord,
  baseline: Date,
  now: Date,
  durationMs: number,
  usageCount: number,
): ScheduleProgress | undefined {
  const measure = measureThreshold(schedule, baseline, now, durationMs, usageCount);
  if (!measure) return undefined;
  const { current, threshold, unit, unitSize } = measure;
  return {
    current: current / unitSize,
    threshold: threshold / unitSize,
    unit,
    ratio: current / threshold,
    ...(schedule.triggerType === ResourceMaintenanceScheduleTriggerType.TIME_INTERVAL
      ? { dueAt: new Date(baseline.getTime() + threshold) }
      : {}),
  };
}

/**
 * The progress of the schedules of one resource, by schedule id, read in the same bounded queries the cron
 * evaluation uses. Paused schedules are measured too.
 */
export async function loadScheduleProgress(
  store: MaintenanceEvaluationStore,
  attribution: ResourceOperatingAttributionService,
  resourceId: number,
  schedules: MaintenanceScheduleRecord[],
  now = new Date(),
): Promise<Map<number, ScheduleProgress>> {
  const progress = new Map<number, ScheduleProgress>();
  if (schedules.length === 0) return progress;
  const createdAt = (await store.findResourceCreatedAt([resourceId])).get(resourceId) ?? now;
  const states = await store.loadServiceCycleStates(
    schedules.map((schedule) => ({
      resourceId,
      scheduleId: schedule.id,
      createdAt,
      countSessions: schedule.triggerType === ResourceMaintenanceScheduleTriggerType.USAGE_COUNT,
    })),
    now,
  );
  const stateOf = new Map(states.map((state) => [state.scheduleId, state]));
  const durations = await attribution.getDurationsForWindows(
    schedules
      .filter((schedule) => schedule.triggerType === ResourceMaintenanceScheduleTriggerType.USAGE_HOURS)
      .map((schedule) => ({
        key: String(schedule.id),
        resourceId,
        start: stateOf.get(schedule.id)?.baseline ?? createdAt,
      })),
    now,
  );
  for (const schedule of schedules) {
    const state = stateOf.get(schedule.id);
    const measured = toScheduleProgress(
      schedule,
      state?.baseline ?? createdAt,
      now,
      selectedDuration(schedule, durations.get(String(schedule.id))),
      state?.completedSessions ?? 0,
    );
    if (measured) progress.set(schedule.id, measured);
  }
  return progress;
}
