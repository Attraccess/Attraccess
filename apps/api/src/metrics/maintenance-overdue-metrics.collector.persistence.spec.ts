import type { ModuleRef } from '@nestjs/core';
import type { DataSource } from 'typeorm';
import { LicenseError } from '../license/license.service';
import { Resource } from '@attraccess/database-entities';
import { TypeOrmOverdueMaintenanceCountReader } from '../database/adapters/metrics/typeorm-metrics-readers';
import { closeTestDataSource, createTestDataSource } from '../test-utils/test-database';
import {
  MaintenanceOverdueMetricsCollector,
  OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS,
} from './maintenance-overdue-metrics.collector';
import type { MetricsService } from './metrics.service';

const HOUR = 3_600_000;

describe('MaintenanceOverdueMetricsCollector', () => {
  let source: DataSource;
  let set: jest.Mock;
  let refreshers: Array<() => Promise<void>>;
  let reader: TypeOrmOverdueMaintenanceCountReader;
  let collector: MaintenanceOverdueMetricsCollector;
  let verifyLicense: jest.Mock;

  const inHours = (hours: number | null) => (hours === null ? null : new Date(Date.now() + hours * HOUR));
  const maintain = (resourceId: number, start: number, end: number | null, completed: number | null = null) =>
    source.query(
      `INSERT INTO resource_maintenance ("resourceId", "startTime", "endTime", "completedAt") VALUES ($1, $2, $3, $4)`,
      [resourceId, inHours(start), inHours(end), inHours(completed)],
    );
  /** What the gauge shows after one metrics collection. */
  const collected = async () => {
    set.mockClear();
    await Promise.all(refreshers.map((refresh) => refresh()));
    expect(set).toHaveBeenCalledTimes(1);
    return set.mock.calls[0][0];
  };

  beforeEach(async () => {
    source = await createTestDataSource();
    await source.query(
      `INSERT INTO resource (id, name, type, "deletedAt")
       VALUES (1, 'Laser', 'machine', NULL), (2, 'Saw', 'machine', NULL), (3, 'Old mill', 'machine', now())`,
    );
    set = jest.fn();
    verifyLicense = jest.fn().mockResolvedValue({});
    refreshers = [];
    reader = new TypeOrmOverdueMaintenanceCountReader(source.getRepository(Resource));
    collector = new MaintenanceOverdueMetricsCollector(
      {
        resourceMaintenanceOverdue: { set },
        registerRefresher: (refresh: () => Promise<void>) => refreshers.push(refresh),
      } as unknown as MetricsService,
      reader,
      { get: () => ({ verifyLicense }) } as unknown as ModuleRef,
    );
    collector.onModuleInit();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await closeTestDataSource(source);
  });

  it('counts each resource with an overdue maintenance once and returns to zero', async () => {
    expect(await collected()).toBe(0);

    await maintain(1, -5, -2);
    await maintain(1, -4, -1);
    await maintain(2, -5, -1);
    expect(await collected()).toBe(2);

    await source.query(`UPDATE resource_maintenance SET "completedAt" = now()`);
    expect(await collected()).toBe(0);
  });

  it('counts nothing while the maintenance module is missing', async () => {
    await maintain(1, -5, -2);
    verifyLicense.mockRejectedValue(new LicenseError('switched off'));
    expect(await collected()).toBe(0);
  });

  it.each([
    ['is still in its planned time', 1, -1, 1, null],
    ['has no planned end', 1, -1, null, null],
    ['has not started', 1, 1, 2, null],
    ['is completed', 1, -5, -2, -1],
    ['belongs to a deleted resource', 3, -5, -2, null],
  ])('does not count a maintenance that %s', async (_name, resourceId, start, end, completed) => {
    await maintain(resourceId, start, end, completed);
    expect(await collected()).toBe(0);
  });

  it('shares a running count between scrapes and gives up waiting after the deadline', async () => {
    let finish: (count: number) => void = () => undefined;
    const count = jest
      .spyOn(reader, 'countResourcesWithOverdueMaintenance')
      .mockReturnValue(new Promise((resolve) => (finish = resolve)));
    jest.useFakeTimers();
    const scrapes = Promise.allSettled([collector.refresh(), collector.refresh()]);
    await jest.advanceTimersByTimeAsync(OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS);

    expect((await scrapes).map((scrape) => scrape.status)).toEqual(['rejected', 'rejected']);
    expect(count).toHaveBeenCalledTimes(1);

    finish(4);
    await jest.advanceTimersByTimeAsync(0);
    expect(set).toHaveBeenCalledWith(4);
  });
});
