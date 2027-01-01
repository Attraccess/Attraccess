import { Global, Module } from '@nestjs/common';
import { AuditPersistenceModule } from '../database/adapters/audit/audit-persistence.module';
import { SettingsModule } from '../settings/settings.module';
import { PLUGIN_AUDIT_HOST_PROVIDER } from '@attraccess/plugins-backend-sdk';
import { AuditService } from './audit.service';
import { AuditController } from './audit.controller';
import { AuditQueryService } from './audit-query.service';
import { PluginAuditHost } from './plugin-audit-host';
import { AuditPhotoCleanupService } from './photos/audit-photo-cleanup.service';
import { AuditPhotoFileStorage } from './photos/audit-photo-file-storage';
import { AuditPhotosService } from './photos/audit-photos.service';
import { AUDIT_RECORDER } from './recorder/audit-event';

/** Global, so domain modules depend only on the AUDIT_RECORDER port and never import this module. */
@Global()
@Module({
  imports: [SettingsModule, AuditPersistenceModule],
  controllers: [AuditController],
  providers: [
    AuditService,
    AuditQueryService,
    AuditPhotosService,
    AuditPhotoFileStorage,
    AuditPhotoCleanupService,
    { provide: AUDIT_RECORDER, useExisting: AuditService },
    { provide: PLUGIN_AUDIT_HOST_PROVIDER, useClass: PluginAuditHost },
  ],
  exports: [
    AUDIT_RECORDER,
    AuditQueryService,
    AuditPhotoFileStorage,
    AuditPersistenceModule,
    PLUGIN_AUDIT_HOST_PROVIDER,
  ],
})
export class AuditModule {}
