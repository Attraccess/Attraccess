import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  BillingTransaction,
  CsvExportTemplate,
  Resource,
  ResourceIntroductionHistoryItem,
  ResourceMaintenance,
  ResourceUsage,
  StatisticsSavedView,
  User,
} from '@attraccess/database-entities';
import { ANALYTICS_READER } from '../../../analytics/analytics-reader.port';
import { CSV_EXPORT_TEMPLATE_STORE } from '../../../analytics/csv-export-template-store.port';
import { USAGE_STATISTICS_READER } from '../../../analytics/usage-statistics/usage-statistics-reader.port';
import { STATISTICS_VIEW_STORE } from '../../../analytics/statistics-views/statistics-view-store.port';
import { UnitOfWorkModule } from '../unit-of-work.module';
import { TypeOrmStatisticsViewStore } from './typeorm-statistics-view.store';
import { TypeOrmAnalyticsReader } from './typeorm-analytics-reader';
import { TypeOrmCsvExportTemplateStore } from './typeorm-csv-export-template-store';
import { TypeOrmUsageStatisticsReader } from './typeorm-usage-statistics-reader';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ResourceUsage,
      BillingTransaction,
      CsvExportTemplate,
      Resource,
      ResourceIntroductionHistoryItem,
      ResourceMaintenance,
      User,
      StatisticsSavedView,
    ]),
    UnitOfWorkModule,
  ],
  providers: [
    { provide: ANALYTICS_READER, useClass: TypeOrmAnalyticsReader },
    { provide: CSV_EXPORT_TEMPLATE_STORE, useClass: TypeOrmCsvExportTemplateStore },
    { provide: USAGE_STATISTICS_READER, useClass: TypeOrmUsageStatisticsReader },
    { provide: STATISTICS_VIEW_STORE, useClass: TypeOrmStatisticsViewStore },
  ],
  exports: [
    ANALYTICS_READER,
    CSV_EXPORT_TEMPLATE_STORE,
    USAGE_STATISTICS_READER,
    STATISTICS_VIEW_STORE,
    UnitOfWorkModule,
  ],
})
export class AnalyticsPersistenceModule {}
