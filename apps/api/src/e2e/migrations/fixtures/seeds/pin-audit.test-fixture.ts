import { AuditPhoto, CompanionPinEvent } from '@attraccess/database-entities';
import type { DataSource } from 'typeorm';

const OPERATION_ID = '00000000-0000-4000-8000-000000000003';

/** A wrong PIN of an iPad, and the photo it took. */
export async function migrationPinAuditSeeds(dataSource: DataSource) {
  const recordedAt = new Date();
  await dataSource.getRepository(CompanionPinEvent).save({ operationId: OPERATION_ID, deviceId: 1, recordedAt });
  await dataSource.getRepository(AuditPhoto).save({
    operationId: OPERATION_ID,
    camera: 'front',
    deviceId: 1,
    state: 'stored',
    filename: 'seed.jpg',
    size: 4,
    recordedAt,
  });
}
