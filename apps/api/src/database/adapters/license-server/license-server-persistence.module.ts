import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Attractap, NFCCard, Resource, ResourceGroup, ResourceUsage, User } from '@attraccess/database-entities';
import { LICENSE_SERVER_LEADER_LOCK } from '../../../license-server/license-server-leader-lock.port';
import { TELEMETRY_STORE } from '../../../license-server/telemetry-store.port';
import { PostgresLicenseServerLeaderLock } from './postgres-license-server-leader-lock';
import { TypeOrmTelemetryStore } from './typeorm-telemetry.store';

@Module({
  imports: [TypeOrmModule.forFeature([User, Resource, Attractap, ResourceGroup, ResourceUsage, NFCCard])],
  providers: [
    { provide: LICENSE_SERVER_LEADER_LOCK, useClass: PostgresLicenseServerLeaderLock },
    { provide: TELEMETRY_STORE, useClass: TypeOrmTelemetryStore },
  ],
  exports: [LICENSE_SERVER_LEADER_LOCK, TELEMETRY_STORE],
})
export class LicenseServerPersistenceModule {}
