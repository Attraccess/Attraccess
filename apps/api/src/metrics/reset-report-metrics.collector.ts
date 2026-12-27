import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { MetricsService } from './metrics.service';
import { RESET_REPORT_COUNT_READER, ResetReportCountReader } from './metrics-readers.port';
import {
  CRASH_WATCHDOG_REASONS,
  POWER_ON_REASONS,
  RESET_REPORT_CATEGORIES,
  ResetReportRow,
  categoryOf,
  describeReaders,
  hourWindow,
} from './reset-report-metrics';
import { sharedRefresh } from './shared-refresh';

export const RESET_REPORT_COUNT_DEADLINE_MS = 5000;

/** Counts stored reset reports of the last hour from the database at every metrics collection. */
@Injectable()
export class ResetReportMetricsCollector implements OnModuleInit {
  readonly refresh = sharedRefresh('Counting reset reports', RESET_REPORT_COUNT_DEADLINE_MS, () => this.collect());

  constructor(
    private readonly metrics: MetricsService,
    @Inject(RESET_REPORT_COUNT_READER)
    private readonly reports: ResetReportCountReader,
  ) {}

  onModuleInit(): void {
    this.metrics.registerRefresher(() => this.refresh());
  }

  private async collect(): Promise<void> {
    const rows = await this.reports.countByReaderAndReason(hourWindow(Date.now()), [
      ...CRASH_WATCHDOG_REASONS,
      ...POWER_ON_REASONS,
    ]);
    this.publish(rows);
  }

  private publish(rows: ResetReportRow[]): void {
    this.metrics.attractapResetReportsLastHour.reset();
    this.metrics.attractapResetReportReadersLastHour.reset();
    for (const category of RESET_REPORT_CATEGORIES) {
      const inCategory = rows.filter((row) => categoryOf(row.resetReason) === category);
      const total = inCategory.reduce((sum, row) => sum + row.count, 0);
      this.metrics.attractapResetReportsLastHour.set({ category }, total);
      if (total > 0) {
        this.metrics.attractapResetReportReadersLastHour.set({ category, readers: describeReaders(inCategory) }, total);
      }
    }
  }
}
