import {
  DevicePicture,
  DevicePictureUpload,
  Flow,
  HttpDevice,
  MqttDevice,
  ResourceFlowNode,
} from '@attraccess/database-entities';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HTTP_DEVICE_STORE } from '../../../devices/custom/http-device-store.port';
import { MQTT_DEVICE_STORE } from '../../../devices/custom/mqtt-device-store.port';
import { DEVICE_PICTURE_STORE } from '../../../devices/pictures/device-picture-store.port';
import { DEVICE_EVALUATION_LOCK } from '../../../devices/device-evaluation-lock.port';
import { DEVICE_FLOW_LOOKUP } from '../../../devices/directory/device-flow-lookup.port';
import { PostgresDeviceEvaluationLock } from './postgres-device-evaluation-lock';
import { TypeOrmDeviceFlowLookup } from './typeorm-device-flow-lookup';
import { TypeOrmDevicePictureStore } from './typeorm-device-picture.store';
import { TypeOrmHttpDeviceStore } from './typeorm-http-device.store';
import { TypeOrmMqttDeviceStore } from './typeorm-mqtt-device.store';

@Module({
  imports: [
    TypeOrmModule.forFeature([ResourceFlowNode, Flow, HttpDevice, MqttDevice, DevicePicture, DevicePictureUpload]),
  ],
  providers: [
    { provide: DEVICE_EVALUATION_LOCK, useClass: PostgresDeviceEvaluationLock },
    { provide: HTTP_DEVICE_STORE, useClass: TypeOrmHttpDeviceStore },
    { provide: MQTT_DEVICE_STORE, useClass: TypeOrmMqttDeviceStore },
    { provide: DEVICE_FLOW_LOOKUP, useClass: TypeOrmDeviceFlowLookup },
    { provide: DEVICE_PICTURE_STORE, useClass: TypeOrmDevicePictureStore },
  ],
  exports: [DEVICE_EVALUATION_LOCK, HTTP_DEVICE_STORE, MQTT_DEVICE_STORE, DEVICE_FLOW_LOOKUP, DEVICE_PICTURE_STORE],
})
export class DevicesPersistenceModule {}
