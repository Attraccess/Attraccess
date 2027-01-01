import { Module } from '@nestjs/common';
import { LicenseService } from './license.service';
import { LicenseController } from './license.controller';
import { LicenseExpiryService } from './license-expiry.service';
import { LicenseGuard } from './license.guard';
import { LicenseKeyChangeRelay } from './license-key-change-relay';
import { LicenseKeysController } from './license-keys.controller';
import { LicenseKeysService } from './license-keys.service';
import { LicenseModulesController } from './license-modules.controller';
import { LicenseModulesService } from './license-modules.service';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [SettingsModule],
  controllers: [LicenseController, LicenseKeysController, LicenseModulesController],
  providers: [
    LicenseService,
    LicenseKeysService,
    LicenseModulesService,
    LicenseGuard,
    LicenseExpiryService,
    LicenseKeyChangeRelay,
  ],
  exports: [LicenseService, LicenseGuard],
})
export class LicenseModule {}
