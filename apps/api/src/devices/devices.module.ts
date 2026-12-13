import { Module } from '@nestjs/common';
import { DevicesPersistenceModule } from '../database/adapters/devices/devices-persistence.module';
import { DeviceEvaluatorService } from './device-evaluator.service';
import { DeviceWatchService } from './device-watch.service';
import { DeviceControlService } from './flow/device-control.service';
import { DeviceNodeSchemaService } from './flow/device-node-schema.service';
import { DeviceNodesService } from './flow/device-nodes.service';
import { DeviceReadService } from './flow/device-read.service';
import { DeviceWaitService } from './flow/device-wait.service';
import { DeviceProviderRegistry } from './provider-registry.service';

/**
 * The devices of every provider and what flows do with them. Knows nothing of flows: the flows module starts them
 * (`DeviceTriggerService`) and runs the nodes.
 */
@Module({
  imports: [DevicesPersistenceModule],
  providers: [
    DeviceProviderRegistry,
    DeviceWatchService,
    DeviceEvaluatorService,
    DeviceReadService,
    DeviceWaitService,
    DeviceControlService,
    DeviceNodeSchemaService,
    DeviceNodesService,
  ],
  exports: [
    DeviceProviderRegistry,
    DeviceWatchService,
    DeviceEvaluatorService,
    DeviceControlService,
    DeviceNodeSchemaService,
    DeviceNodesService,
  ],
})
export class DevicesModule {}
