import { Module } from '@nestjs/common';
import { SettingsPersistenceModule } from '../database/adapters/settings/settings-persistence.module';
import { SettingsService } from './settings.service';
import { SettingsController } from './settings.controller';
import { EncryptionModule } from '../encryption/encryption.module';
import { SettingsStoreService } from './settings-store.service';
import { SmtpSettingsService } from './smtp-settings.service';
import { ServerSettingsService } from './server-settings.service';
import { FirstTimeSetupMailService } from './first-time-setup-mail.service';
import { SettingsAdministrationService } from './settings-administration.service';

@Module({
  imports: [EncryptionModule, SettingsPersistenceModule],
  providers: [
    SettingsStoreService,
    SmtpSettingsService,
    SettingsService,
    ServerSettingsService,
    SettingsAdministrationService,
    FirstTimeSetupMailService,
  ],
  controllers: [SettingsController],
  exports: [SettingsService, ServerSettingsService, SettingsStoreService],
})
export class SettingsModule {}
