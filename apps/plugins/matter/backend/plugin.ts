// Matter plugin — backend half.
//
// Who owns what (ATT-1505, docs/en/plugins/matter/architecture.md): the sidecar runs Matter and keeps nothing; this
// plugin holds the one store of every Matter fact (the sidecar's matter.js storage, encrypted, in the plugin's table),
// serves the devices live from the sidecar and writes self-contained history to the audit log. Matter knows nothing of
// resources: a resource's devices are found only through its flows' Matter nodes (ATT-1556). The sidecar being absent, restarting or incompatible never stops this plugin from loading.
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import type { DynamicModule } from '@nestjs/common';
import { MatterBatterySettingsController } from './battery/controller';
import { MatterOverviewController } from './devices/overview.controller';
import { MatterDeviceOverviewService } from './devices/overview.service';
import { EMAIL_TEMPLATES, NOTIFICATION_CATEGORIES } from './battery/messages';
import { MatterBatteryNotifier } from './battery/notifier.service';
import { MatterBatterySettingsService } from './battery/settings.service';
import { MatterCommandAuditService } from './commands/audit.service';
import { MatterCommandService } from './commands/command.service';
import { MatterCommandsController } from './commands/controller';
import { MatterEndpointReadService } from './commands/read.service';
import { MatterCommandRegistry } from './commands/registry';
import { MatterCommissioningController } from './commissioning/controller';
import { MatterBluetoothController } from './ble/controller';
import { MatterBleRelayTopics } from './ble/relay-topics';
import { MatterBleService } from './ble/service';
import { MatterCommissioningService } from './commissioning/commissioning.service';
import { MatterOperationGate } from './commissioning/operation-gate';
import { MatterNodeRemovalService } from './commissioning/removal.service';
import { MatterNodeSharingService } from './commissioning/sharing.service';
import { MATTER_AUDIT_DOMAIN } from './connection/audit';
import { MatterConnectionController } from './connection/controller';
import { MatterConnectionService } from './connection/connection.service';
import { MatterSettingsService } from './connection/settings.service';
import { DeviceAuditService } from './devices/audit.service';
import { MatterChangeBus } from './devices/change-bus';
import { MatterDevicesController } from './devices/controller';
import { MatterDeviceEventService } from './devices/device-events.service';
import { MatterHistoryService } from './devices/history.service';
import { MatterIngestionService } from './devices/ingestion.service';
import { MatterLabelService } from './devices/label.service';
import { MatterDeviceReadService } from './devices/live.service';
import { MatterLiveUpdatesService } from './devices/live-updates.service';
import { MatterObservedValues } from './devices/observed.service';
import { MatterRecoveryService } from './devices/recovery.service';
import { MatterResourceDevicesController } from './devices/resource-devices.controller';
import { MatterResourceDevicesService } from './devices/resource-devices.service';
import { MatterEndpointStateService } from './devices/state.service';
import { createMatterControlNode } from './flow/control-node';
import { MatterFlowControlService } from './flow/control.service';
import { MatterDeviceWatchService } from './flow/device-watch.service';
import { createMatterStateNodes, type StateNodeServices } from './flow/state-nodes';
import { MatterStateReadService } from './flow/state-read.service';
import { MatterStateSchemaService } from './flow/state-schema.service';
import { MatterFlowTriggerService } from './flow/trigger.service';
import { MatterStateWaitService } from './flow/wait.service';
import { MatterFabricController } from './fabric/controller';
import { MatterFabricService } from './fabric/fabric.service';
import { MATTER_PERMISSIONS } from './permissions';
import { PLUGIN_CONTEXT } from './plugin-context';
import { MATTER_STORAGE } from './plugin-storage/tables';
import { MatterStorageService } from './storage/service';

class MatterPluginModule {}

// Flow node definitions are read before Nest builds the plugin's services; the nodes reach the same instances the
// controllers use through this binding, set when the module is built.
type FlowServices = StateNodeServices & { control: MatterFlowControlService };
const flowServices = new WeakMap<PluginContext, FlowServices>();
function flowServicesOf(context: PluginContext): FlowServices {
  const service = flowServices.get(context);
  if (!service) throw new Error('The Matter flow services are not initialized.');
  return service;
}

const plugin: PluginBackendModule = {
  // The plugin's own tables: declared in ./plugin-storage/tables, created, adopted and migrated by the host.
  storage: MATTER_STORAGE,
  auditDomains: [MATTER_AUDIT_DOMAIN],
  // ATT-1003: least-privilege Matter and Thread keys; every route requires one (see ./permissions).
  permissions: MATTER_PERMISSIONS,
  // ATT-1548: battery notices (low, critical, replace, charging fault), in-app and by email.
  notificationCategories: NOTIFICATION_CATEGORIES,
  // ATT-1548: one node controls any profile command, generated from the manifest.
  // ATT-1010: and five start a flow from a device, read a value or wait for one.
  flowNodes: (context) => [
    createMatterControlNode(() => flowServicesOf(context).control),
    ...createMatterStateNodes(() => flowServicesOf(context)),
  ],
  emailTemplates: EMAIL_TEMPLATES,
  register(context: PluginContext): DynamicModule {
    return {
      module: MatterPluginModule,
      controllers: [
        MatterConnectionController,
        MatterDevicesController,
        MatterCommandsController,
        MatterCommissioningController,
        MatterFabricController,
        MatterBluetoothController,
        MatterBatterySettingsController,
        MatterOverviewController,
        MatterResourceDevicesController,
      ],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        MatterSettingsService,
        MatterConnectionService,
        // The sidecar's matter.js storage, served over the storage channel.
        MatterStorageService,
        DeviceAuditService,
        MatterChangeBus,
        MatterDeviceReadService,
        MatterObservedValues,
        MatterEndpointStateService,
        MatterLabelService,
        // ATT-1011: typed profile commands and safe reads. The flow node (ATT-1006) calls MatterCommandService.
        MatterCommandRegistry,
        MatterCommandAuditService,
        MatterCommandService,
        MatterEndpointReadService,
        // ATT-1004: device events, health edges and the history.
        MatterDeviceEventService,
        MatterRecoveryService,
        MatterHistoryService,
        MatterIngestionService,
        MatterLiveUpdatesService,
        MatterFabricService,
        // ATT-1548: battery notices and their levels.
        MatterBatterySettingsService,
        MatterBatteryNotifier,
        MatterDeviceOverviewService,
        // ATT-1556: the devices a resource's flows use, for the resource page tile (TRIGGER_FLOWS).
        MatterResourceDevicesService,
        MatterFlowControlService,
        // ATT-1010: the devices flows watch, their triggers, reads and waits.
        MatterDeviceWatchService,
        MatterFlowTriggerService,
        MatterStateSchemaService,
        MatterStateReadService,
        MatterStateWaitService,
        {
          provide: 'matter-flow-services',
          inject: [
            MatterFlowControlService,
            MatterStateSchemaService,
            MatterFlowTriggerService,
            MatterStateReadService,
            MatterStateWaitService,
          ],
          useFactory: (
            control: MatterFlowControlService,
            schemas: MatterStateSchemaService,
            triggers: MatterFlowTriggerService,
            reads: MatterStateReadService,
            waits: MatterStateWaitService,
          ) => {
            const services = { control, schemas, triggers, reads, waits, logger: context.logger };
            flowServices.set(context, services);
            return {
              onModuleDestroy: () => {
                if (flowServices.get(context) === services) flowServices.delete(context);
              },
            };
          },
        },
        // ATT-1002: commissioning, removal from the fabric and sharing.
        MatterOperationGate,
        // ATT-1008: the Bluetooth carriers (browser relay and reader) of a commissioning session.
        MatterBleService,
        MatterBleRelayTopics,
        MatterCommissioningService,
        MatterNodeRemovalService,
        MatterNodeSharingService,
      ],
    };
  },
};

export default plugin;
