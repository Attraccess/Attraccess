import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { OVERDUE_MAINTENANCE_COUNT_READER, OverdueMaintenanceCountReader } from './metrics-readers.port';
import { sharedRefresh } from './shared-refresh';

export const OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS = 5000;

/** Counts the resources with an overdue maintenance from the database at every metrics collection. */
@Injectable()
export class MaintenanceOverdueMetricsCollector implements OnModuleInit {
  readonly refresh = sharedRefresh('Counting overdue maintenances', OVERDUE_MAINTENANCE_COUNT_DEADLINE_MS, async () => {
    this.metrics.resourceMaintenanceOverdue.set(
      await this.maintenances.countResourcesWithOverdueMaintenance(new Date()),
    );
  });

  constructor(
    private readonly metrics: MetricsService,
    @Inject(OVERDUE_MAINTENANCE_COUNT_READER)
    private readonly maintenances: OverdueMaintenanceCountReader,
  ) {}

  onModuleInit(): void {
    this.metrics.registerRefresher(() => this.refresh());
  }
}
