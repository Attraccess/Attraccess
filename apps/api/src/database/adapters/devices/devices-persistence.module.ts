import { CustomDevice, Flow, ResourceFlowNode } from '@attraccess/database-entities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CUSTOM_DEVICE_STORE } from '../../../devices/custom/custom-device-store.port';
import { DEVICE_EVALUATION_LOCK } from '../../../devices/device-evaluation-lock.port';
import { DEVICE_FLOW_LOOKUP } from '../../../devices/directory/device-flow-lookup.port';
import { PostgresDeviceEvaluationLock } from './postgres-device-evaluation-lock';
import { TypeOrmCustomDeviceStore } from './typeorm-custom-device.store';
import { TypeOrmDeviceFlowLookup } from './typeorm-device-flow-lookup';

@Module({
  imports: [TypeOrmModule.forFeature([ResourceFlowNode, Flow, CustomDevice])],
  providers: [
    { provide: DEVICE_EVALUATION_LOCK, useClass: PostgresDeviceEvaluationLock },
    { provide: CUSTOM_DEVICE_STORE, useClass: TypeOrmCustomDeviceStore },
    { provide: DEVICE_FLOW_LOOKUP, useClass: TypeOrmDeviceFlowLookup },
  ],
  exports: [DEVICE_EVALUATION_LOCK, CUSTOM_DEVICE_STORE, DEVICE_FLOW_LOOKUP],
})
export class DevicesPersistenceModule {}
