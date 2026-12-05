import { Module } from '@nestjs/common';
import { LicenseService } from './license.service';
import { LicenseController } from './license.controller';
import { LicenseGuard } from './license.guard';
import { LicenseKeysController } from './license-keys.controller';
import { LicenseKeysService } from './license-keys.service';
import { SettingsModule } from '../settings/settings.module';

@Module({
  imports: [SettingsModule],
  controllers: [LicenseController, LicenseKeysController],
  providers: [LicenseService, LicenseKeysService, LicenseGuard],
  exports: [LicenseService, LicenseGuard],
})
export class LicenseModule {}
