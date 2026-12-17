import { CustomDevice, DeviceSplitNotice, Flow, ResourceFlowNode } from '@attraccess/database-entities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CUSTOM_DEVICE_STORE } from '../../../devices/custom/custom-device-store.port';
import { DEVICE_EVALUATION_LOCK } from '../../../devices/device-evaluation-lock.port';
import { DEVICE_FLOW_LOOKUP } from '../../../devices/directory/device-flow-lookup.port';
import { DEVICE_SPLIT_NOTICE_STORE } from '../../../devices/split-notice/device-split-notice.port';
import { PostgresDeviceEvaluationLock } from './postgres-device-evaluation-lock';
import { TypeOrmCustomDeviceStore } from './typeorm-custom-device.store';
import { TypeOrmDeviceFlowLookup } from './typeorm-device-flow-lookup';
import { TypeOrmDeviceSplitNoticeStore } from './typeorm-device-split-notice.store';

@Module({
  imports: [TypeOrmModule.forFeature([ResourceFlowNode, Flow, CustomDevice, DeviceSplitNotice])],
  providers: [
    { provide: DEVICE_EVALUATION_LOCK, useClass: PostgresDeviceEvaluationLock },
    { provide: CUSTOM_DEVICE_STORE, useClass: TypeOrmCustomDeviceStore },
    { provide: DEVICE_FLOW_LOOKUP, useClass: TypeOrmDeviceFlowLookup },
    { provide: DEVICE_SPLIT_NOTICE_STORE, useClass: TypeOrmDeviceSplitNoticeStore },
  ],
  exports: [DEVICE_EVALUATION_LOCK, CUSTOM_DEVICE_STORE, DEVICE_FLOW_LOOKUP, DEVICE_SPLIT_NOTICE_STORE],
})
export class DevicesPersistenceModule {}
