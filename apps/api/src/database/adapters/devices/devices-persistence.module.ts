import { Module } from '@nestjs/common';
import { DEVICE_EVALUATION_LOCK } from '../../../devices/device-evaluation-lock.port';
import { PostgresDeviceEvaluationLock } from './postgres-device-evaluation-lock';

@Module({
  providers: [{ provide: DEVICE_EVALUATION_LOCK, useClass: PostgresDeviceEvaluationLock }],
  exports: [DEVICE_EVALUATION_LOCK],
})
export class DevicesPersistenceModule {}
