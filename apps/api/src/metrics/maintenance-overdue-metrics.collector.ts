import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { LicenseModuleType, LicenseService } from '../license/license.service';
import { isModuleAvailable } from '../license/module-available';
import { MetricsService } from './metrics.service';
import { OVERDUE_MAINTENANCE_COUNT_READER, OverdueMaintenanceCountReader } from './metrics-readers.port';
import { sharedRefresh } from './shared-refresh';

export const OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS = 5000;

/** Counts the resources with an overdue maintenance from the database at every metrics collection. */
@Injectable()
export class MaintenanceOverdueMetricsCollector implements OnModuleInit {
  readonly refresh = sharedRefresh('Counting overdue maintenances', OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS, async () => {
    // Without the module nothing is overdue, so no alert on this gauge fires. Looked up per call: the license module
    // is not part of the metrics module.
    const license = this.moduleRef.get(LicenseService, { strict: false });
    this.metrics.resourceMaintenanceOverdue.set(
      (await isModuleAvailable(license, LicenseModuleType.MAINTENANCE))
        ? await this.maintenances.countResourcesWithOverdueMaintenance(new Date())
        : 0,
    );
  });

  constructor(
    private readonly metrics: MetricsService,
    @Inject(OVERDUE_MAINTENANCE_COUNT_READER)
    private readonly maintenances: OverdueMaintenanceCountReader,
    private readonly moduleRef: ModuleRef,
  ) {}

  onModuleInit(): void {
    this.metrics.registerRefresher(() => this.refresh());
  }
}
