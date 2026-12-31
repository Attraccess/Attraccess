import { Module } from '@nestjs/common';
import { AUDIT_STORE } from '../../../audit/audit-persistence.port';
import { AUDIT_PHOTO_STORE } from '../../../audit/photos/audit-photo-store.port';
import { TypeOrmAuditPhotoStore } from './typeorm-audit-photo.store';
import { PostgresAuditStore } from './postgres-audit-store';

/** Provides the audit persistence ports with the PostgreSQL adapter. The audit module imports it. */
@Module({
  providers: [
    { provide: AUDIT_STORE, useClass: PostgresAuditStore },
    { provide: AUDIT_PHOTO_STORE, useClass: TypeOrmAuditPhotoStore },
  ],
  exports: [AUDIT_STORE, AUDIT_PHOTO_STORE],
})
export class AuditPersistenceModule {}
