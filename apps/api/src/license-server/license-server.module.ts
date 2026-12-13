import { Module } from '@nestjs/common';
import { LicenseServerPersistenceModule } from '../database/adapters/license-server/license-server-persistence.module';
import { LicenseModule } from '../license/license.module';
import { SettingsModule } from '../settings/settings.module';
import { LicenseExpiryService } from './license-expiry.service';
import { LicenseServerClient } from './license-server.client';
import { LicenseServerController } from './license-server.controller';
import { LicenseServerStateService } from './license-server-state.service';
import { LicenseServerSyncService } from './license-server-sync.service';
import { ManagedLicenseKeysService } from './managed-license-keys.service';
import { TelemetryReportService } from './telemetry-report.service';
import { TelemetryReporter } from './telemetry-reporter.service';

@Module({
  imports: [LicenseModule, SettingsModule, LicenseServerPersistenceModule],
  controllers: [LicenseServerController],
  providers: [
    LicenseServerClient,
    LicenseServerStateService,
    LicenseServerSyncService,
    ManagedLicenseKeysService,
    LicenseExpiryService,
    TelemetryReportService,
    TelemetryReporter,
  ],
})
export class LicenseServerModule {}
