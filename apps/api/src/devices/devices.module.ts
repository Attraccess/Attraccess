import { Module } from '@nestjs/common';
import { DevicesPersistenceModule } from '../database/adapters/devices/devices-persistence.module';
import { LiveTopicsModule } from '../live-updates/live-topics.module';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { MqttModule } from '../mqtt/mqtt.module';
import { ResourceListVisibilityModule } from '../resources/visibility/resource-list-visibility.module';
import { CustomDeviceActionsService } from './custom/actions/custom-device-actions.service';
import { CustomDeviceAuditService } from './custom/custom-device-audit.service';
import { CustomDeviceController } from './custom/custom-device.controller';
import { CustomDeviceProvider } from './custom/custom-device.provider';
import { CustomDeviceService } from './custom/custom-device.service';
import { CustomDeviceDiscoveryService } from './custom/discovery/custom-device-discovery.service';
import { HttpPollsService } from './custom/http/http-polls.service';
import { MqttExchangeService } from './custom/mqtt/mqtt-exchange.service';
import { MqttTopicsService } from './custom/mqtt/mqtt-topics.service';
import { CustomDeviceTrialService } from './custom/trial/custom-device-trial.service';
import { DeviceDirectoryController } from './directory/device-directory.controller';
import { DeviceDirectoryService } from './directory/device-directory.service';
import { DeviceLiveTopicsProvider } from './directory/device-live-topics.provider';
import { DeviceManagementService } from './directory/device-management.service';
import { DeviceLookupService } from './directory/device-lookup.service';
import { DevicePresenterService } from './directory/device-presenter.service';
import { DeviceViewService } from './directory/device-view.service';
import { ResourceDevicesController } from './directory/resource-devices.controller';
import { ResourceDevicesService } from './directory/resource-devices.service';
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
  imports: [DevicesPersistenceModule, MqttPersistenceModule, MqttModule, ResourceListVisibilityModule, LiveTopicsModule],
  controllers: [CustomDeviceController, DeviceDirectoryController, ResourceDevicesController],
  providers: [
    DeviceProviderRegistry,
    DeviceWatchService,
    DeviceEvaluatorService,
    DeviceReadService,
    DeviceWaitService,
    DeviceControlService,
    DeviceNodeSchemaService,
    DeviceNodesService,
    DeviceLookupService,
    DeviceViewService,
    DevicePresenterService,
    DeviceDirectoryService,
    DeviceManagementService,
    DeviceLiveTopicsProvider,
    ResourceDevicesService,
    CustomDeviceService,
    CustomDeviceAuditService,
    CustomDeviceActionsService,
    CustomDeviceTrialService,
    CustomDeviceDiscoveryService,
    CustomDeviceProvider,
    HttpPollsService,
    MqttTopicsService,
    MqttExchangeService,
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
