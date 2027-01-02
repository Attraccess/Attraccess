import { Module } from '@nestjs/common';
import { FileStorageModule } from '../common/modules/file-storage.module';
import { DevicesPersistenceModule } from '../database/adapters/devices/devices-persistence.module';
import { LiveTopicsModule } from '../live-updates/live-topics.module';
import { MqttPersistenceModule } from '../database/adapters/mqtt/mqtt-persistence.module';
import { MqttModule } from '../mqtt/mqtt.module';
import { ResourceListVisibilityModule } from '../resources/visibility/resource-list-visibility.module';
import { HttpDeviceActionsService } from './custom/actions/http-device-actions.service';
import { MqttDeviceActionsService } from './custom/actions/mqtt-device-actions.service';
import { CustomDeviceAuditService } from './custom/custom-device-audit.service';
import { MqttDeviceDiscoveryService } from './custom/discovery/mqtt-device-discovery.service';
import { MqttDevicePictureLookupService } from './custom/discovery/mqtt-device-picture-lookup.service';
import { HttpDeviceController } from './custom/http-device.controller';
import { HttpDeviceProvider } from './custom/http-device.provider';
import { HttpDeviceService } from './custom/http-device.service';
import { HttpPollsService } from './custom/http/http-polls.service';
import { MqttDeviceController } from './custom/mqtt-device.controller';
import { MqttDeviceProvider } from './custom/mqtt-device.provider';
import { MqttDeviceService } from './custom/mqtt-device.service';
import { MqttExchangeService } from './custom/mqtt/mqtt-exchange.service';
import { MqttTopicsService } from './custom/mqtt/mqtt-topics.service';
import { HttpDeviceTrialService } from './custom/trial/http-device-trial.service';
import { MqttDeviceTrialService } from './custom/trial/mqtt-device-trial.service';
import { DesiredStateLedger } from './desired-state/desired-state-ledger.service';
import { DeviceInterruptionService } from './desired-state/device-interruption.service';
import { DeviceRestoreService } from './desired-state/device-restore.service';
import { DeviceRecoveryService } from './desired-state/device-recovery.service';
import { DeviceTurnsService } from './desired-state/device-turns.service';
import { DeviceDirectoryController } from './directory/device-directory.controller';
import { DeviceDirectoryService } from './directory/device-directory.service';
import { DeviceLiveTopicsProvider } from './directory/device-live-topics.provider';
import { DeviceManagementService } from './directory/device-management.service';
import { DeviceLookupService } from './directory/device-lookup.service';
import { DevicePresenterService } from './directory/device-presenter.service';
import { DeviceViewService } from './directory/device-view.service';
import { ResourceDevicesController } from './directory/resource-devices.controller';
import { ResourceDevicesService } from './directory/resource-devices.service';
import { DevicePictureController } from './pictures/device-picture.controller';
import { DevicePictureUploadService } from './pictures/device-picture-upload.service';
import { DeviceUploadCleanupService } from './pictures/device-upload-cleanup.service';
import { DevicePictureService } from './pictures/device-picture.service';
import { DeviceEvaluatorService } from './device-evaluator.service';
import { DeviceWatchService } from './device-watch.service';
import { DeviceControlService } from './flow/device-control.service';
import { DeviceNodeSchemaService } from './flow/device-node-schema.service';
import { DeviceNodesService } from './flow/device-nodes.service';
import { DeviceReadService } from './flow/device-read.service';
import { DeviceWaitService } from './flow/device-wait.service';
import { DeviceProviderRegistry } from './provider-registry.service';

/**
 * The devices of every provider and what flows do with them. Runs no flows: the flows module starts them
 * (`DeviceTriggerService`) and runs the nodes. What they set is remembered and restored here.
 */
@Module({
  imports: [
    DevicesPersistenceModule,
    MqttPersistenceModule,
    MqttModule,
    ResourceListVisibilityModule,
    LiveTopicsModule,
    FileStorageModule,
  ],
  // Before the directory: `devices/http/:id` is no `devices/:provider/:deviceId`.
  controllers: [
    HttpDeviceController,
    MqttDeviceController,
    DevicePictureController,
    DeviceDirectoryController,
    ResourceDevicesController,
  ],
  providers: [
    DeviceProviderRegistry,
    DeviceWatchService,
    DeviceEvaluatorService,
    DeviceReadService,
    DeviceWaitService,
    DeviceTurnsService,
    DesiredStateLedger,
    DeviceControlService,
    DeviceRestoreService,
    DeviceRecoveryService,
    DeviceInterruptionService,
    DeviceNodeSchemaService,
    DeviceNodesService,
    DeviceLookupService,
    DeviceViewService,
    DevicePresenterService,
    DeviceDirectoryService,
    DeviceManagementService,
    DeviceLiveTopicsProvider,
    ResourceDevicesService,
    HttpDeviceService,
    MqttDeviceService,
    CustomDeviceAuditService,
    HttpDeviceActionsService,
    MqttDeviceActionsService,
    HttpDeviceTrialService,
    MqttDeviceTrialService,
    MqttDeviceDiscoveryService,
    MqttDevicePictureLookupService,
    DevicePictureService,
    DevicePictureUploadService,
    DeviceUploadCleanupService,
    HttpDeviceProvider,
    MqttDeviceProvider,
    HttpPollsService,
    MqttTopicsService,
    MqttExchangeService,
  ],
  exports: [
    DevicesPersistenceModule,
    DeviceLookupService,
    DeviceProviderRegistry,
    DeviceWatchService,
    DeviceEvaluatorService,
    DeviceControlService,
    DeviceNodeSchemaService,
    DeviceNodesService,
    DeviceInterruptionService,
    MqttDeviceService,
  ],
})
export class DevicesModule {}
