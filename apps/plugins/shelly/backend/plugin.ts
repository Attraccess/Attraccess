// Shelly management plugin — backend half.
//
// A persisted device registry with a manual add-by-IP flow and a
// generation/model probe (ATT-496), plus mDNS + subnet-scan auto-discovery that
// populates it (ATT-497), device info + admin password management (ATT-498), and
// device-side MQTT broker configuration with optional broker user provisioning (ATT-499, ACCESS_MQTT_SERVERS). The device admin password is
// stored encrypted with the host's `context.secrets` (MANAGE_SECRETS) and used for every authenticated device call.
// Built as a first-class nx app (tag type:plugin); see
// apps/plugins/scripts for the shared esbuild/Vite/zip recipe.
//
// The plugin registers a NestJS module whose controller is mounted into the host
// API. Its device registry lives in plugin storage: the `storage` declaration below
// (see devices/registry/storage.ts) is created and migrated by the host, and the
// registry service reads and writes it through the record port (`context.storage`).
//
// ATT-1556: the `plugin.shelly.control` flow node switches a device's output, and its device id is what links a Shelly to
// the resource whose flow holds it. The resource page tile lists those devices through the host's flow node lookup
// (TRIGGER_FLOWS); nothing else links a device to a resource.
//
// ATT-1566: `plugin.shelly.state-changed` starts flows and `plugin.shelly.read-state` reads a value, power and energy
// included. The devices of the first are observed (watch/): Gen2+ over the device's WebSocket, Gen1 by polling.
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { DynamicModule } from '@nestjs/common';
import { DeviceRegistryService } from './devices/registry/service';
import { DiscoveryService } from './devices/discovery/service';
import { shellyStorage } from './devices/registry/storage';
import { ShellyProbeService } from './devices/discovery/probe.service';
import { ShellyController } from './devices/controller';
import { ShellyDeviceApiService } from './communication/device-api.service';
import { ShellyFirmwareService } from './firmware/service.service';
import { ShellyHttpClient } from './communication/http-client';
import { ShellyLiveUpdatesService } from './firmware/live-updates.service';
import { DeviceCredentialsService } from './devices/credentials/service';
import { ShellyMqttApiService } from './communication/mqtt-api.service';
import { ShellyMqttService } from './devices/mqtt/service';
import { createShellyControlNode } from './flow/control-node';
import { ShellyFlowControlService } from './flow/control.service';
import { createShellyStateNodes, type StateNodeServices } from './flow/state-nodes';
import { ShellyStateReadService } from './flow/state-read.service';
import { ShellyStateSchemaService } from './flow/state-schema.service';
import { ShellyFlowTriggerService } from './flow/trigger.service';
import { ShellyResourceDevicesController } from './resources/controller';
import { ShellyReachabilityService } from './resources/reachability.service';
import { ShellyResourceDevicesService } from './resources/service';
import { ShellyDeviceWatchService } from './watch/watch.service';

// The host hands each plugin its PluginContext under this token. Recreate it
// locally (do not import the value) so the artifact has no runtime dependency on
// the SDK: Symbol.for() resolves against the process-global registry, so this is
// the exact same symbol the host registers.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

class ShellyPluginModule {}

interface FlowServices extends StateNodeServices {
  control: ShellyFlowControlService;
}

// Flow node definitions are read before Nest builds the plugin's services; the nodes reach the same instances the
// controllers use through this binding, set when the module is built.
const flowServices = new WeakMap<PluginContext, FlowServices>();
function servicesOf(context: PluginContext): FlowServices {
  const service = flowServices.get(context);
  if (!service) throw new Error('The Shelly flow services are not initialized.');
  return service;
}

const plugin: PluginBackendModule = {
  // The host creates/adopts the declared tables at load time (gated on PLUGIN_STORAGE).
  storage: shellyStorage,
  flowNodes: (context) => [
    createShellyControlNode(() => servicesOf(context).control),
    ...createShellyStateNodes(() => servicesOf(context), context.logger),
  ],
  register(context: PluginContext): DynamicModule {
    return {
      module: ShellyPluginModule,
      controllers: [ShellyController, ShellyResourceDevicesController],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        DeviceRegistryService,
        ShellyProbeService,
        DiscoveryService,
        ShellyHttpClient,
        ShellyDeviceApiService,
        DeviceCredentialsService,
        ShellyFirmwareService,
        ShellyLiveUpdatesService,
        ShellyMqttApiService,
        ShellyMqttService,
        ShellyFlowControlService,
        ShellyDeviceWatchService,
        ShellyFlowTriggerService,
        ShellyStateSchemaService,
        ShellyStateReadService,
        {
          provide: 'shelly-flow-services',
          inject: [
            ShellyFlowControlService,
            ShellyStateSchemaService,
            ShellyFlowTriggerService,
            ShellyStateReadService,
          ],
          useFactory: (
            control: ShellyFlowControlService,
            schemas: ShellyStateSchemaService,
            triggers: ShellyFlowTriggerService,
            reads: ShellyStateReadService,
          ) => {
            const services: FlowServices = { control, schemas, triggers, reads };
            flowServices.set(context, services);
            return {
              onModuleDestroy: () => {
                if (flowServices.get(context) === services) flowServices.delete(context);
              },
            };
          },
        },
        ShellyReachabilityService,
        ShellyResourceDevicesService,
      ],
    };
  },
};

export default plugin;
