import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { CsvExportTemplatesController } from './csv-export-templates.controller';
import { BillingExportAccessService } from './billing-export-access.service';
import { LicenseModule } from '../license/license.module';
import { CsvExportTemplatesService } from './csv-export-templates.service';
import { AnalyticsPersistenceModule } from '../database/adapters/analytics/analytics-persistence.module';
import { ResourceOperatingIntervalModule } from '../resources/operating-intervals/resource-operating-interval.module';
import { UsageStatisticsController } from './usage-statistics/usage-statistics.controller';
import { UsageStatisticsService } from './usage-statistics/usage-statistics.service';
import { StatisticsViewsController } from './statistics-views/statistics-views.controller';
import { StatisticsViewsService } from './statistics-views/statistics-views.service';

@Module({
  imports: [AnalyticsPersistenceModule, ResourceOperatingIntervalModule, LicenseModule],
  controllers: [
    AnalyticsController,
    CsvExportTemplatesController,
    UsageStatisticsController,
    StatisticsViewsController,
  ],
  providers: [
    AnalyticsService,
    CsvExportTemplatesService,
    BillingExportAccessService,
    UsageStatisticsService,
    StatisticsViewsService,
  ],
})
export class AnalyticsModule {}
