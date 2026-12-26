import { Module } from '@nestjs/common';
import { ResourceFlowsController } from './resource-flows.controller';
import { GlobalFlowsController } from './global-flows.controller';
import { GlobalFlowLogsController } from './global-flow-logs.controller';
import { FlowEditSessionService } from './edit-session/flow-edit-session.service';
import {
  GlobalFlowEditSessionController,
  ResourceFlowEditSessionController,
} from './edit-session/flow-edit-session.controllers';
import { ResourceFlowLogsController } from './resource-flow-logs.controller';
import { GlobalFlowVariablesController } from './variables/global-flow-variables.controller';
import { ResourceFlowScopedVariablesController } from './variables/resource-flow-scoped-variables.controller';
import { NamedFlowsService } from './named-flows.service';
import { ResourceNamedFlowsController } from './resource-named-flows.controller';
import { FlowDocumentValidatorService } from './repair/flow-document-validator.service';
import { FlowRepairService } from './repair/flow-repair.service';
import { GlobalFlowRepairController } from './repair/global-flow-repair.controller';
import { ResourceFlowRepairController } from './repair/resource-flow-repair.controller';
import { FlowEventTriggersService } from './execution/flow-event-triggers.service';
import { ResourceFlowsService } from './resource-flows.service';
import { ResourceFlowsExecutorService } from './execution/resource-flows-executor.service';
import { FlowLogRecorderService } from './logs/flow-log-recorder.service';
import { ResourceFlowVariablesController } from './variables/resource-flow-variables.controller';
import { ResourceFlowVariablesService } from './variables/resource-flow-variables.service';
import { ResourceFlowVariableTriggerService } from './variables/resource-flow-variable-trigger.service';
import { FlowPersistenceModule } from '../../database/adapters/flows/flow-persistence.module';
import { MaintenancePersistenceModule } from '../../database/adapters/resources/maintenance-persistence.module';
import { ResourceHealthModule } from '../health/resource-health.module';
import { DevicesModule } from '../../devices/devices.module';
import { DEVICE_FLOW_STARTER, DeviceTriggerService } from '../../devices/flow/device-trigger.service';
import { ResourceOperatingIntervalModule } from '../operating-intervals/resource-operating-interval.module';
import { ResourceListVisibilityModule } from '../visibility/resource-list-visibility.module';
import { UsagePersistenceModule } from '../../database/adapters/usage/usage-persistence.module';
import { DeviceReplacementController } from './device-replacement/device-replacement.controller';
import { DeviceReplacementService } from './device-replacement/device-replacement.service';
import { MqttReplacementController } from './device-replacement/mqtt-replacement.controller';
import { MqttReplacementService } from './device-replacement/mqtt-replacement.service';

@Module({
  imports: [
    ResourceListVisibilityModule,
    FlowPersistenceModule,
    MaintenancePersistenceModule,
    ResourceHealthModule,
    DevicesModule,
    ResourceOperatingIntervalModule,
    UsagePersistenceModule,
  ],
  // The log controllers come first: their `logs` routes must be matched before the `:flowId` routes.
  controllers: [
    ResourceFlowLogsController,
    GlobalFlowLogsController,
    ResourceFlowRepairController,
    GlobalFlowRepairController,
    ResourceFlowsController,
    ResourceNamedFlowsController,
    GlobalFlowsController,
    ResourceFlowEditSessionController,
    GlobalFlowEditSessionController,
    ResourceFlowVariablesController,
    ResourceFlowScopedVariablesController,
    GlobalFlowVariablesController,
    DeviceReplacementController,
    MqttReplacementController,
  ],
  providers: [
    FlowLogRecorderService,
    ResourceFlowsService,
    NamedFlowsService,
    FlowEditSessionService,
    FlowDocumentValidatorService,
    FlowRepairService,
    FlowEventTriggersService,
    ResourceFlowsExecutorService,
    ResourceFlowVariablesService,
    ResourceFlowVariableTriggerService,
    { provide: DEVICE_FLOW_STARTER, useExisting: ResourceFlowsExecutorService },
    DeviceTriggerService,
    DeviceReplacementService,
    MqttReplacementService,
  ],
  exports: [ResourceFlowsService, ResourceFlowsExecutorService, ResourceFlowVariablesService, FlowLogRecorderService],
})
export class ResourceFlowsModule {}
