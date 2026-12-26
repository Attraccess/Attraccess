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
// ATT-1575: the registered devices are offered to flows, the Devices page and the resource page through
// `context.devices` (see provider/provider.service.ts). The plugin has no flow nodes of its own.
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
import { AddressClaims } from './devices/discovery/address-claims';
import { ShellyMqttApiService } from './communication/mqtt-api.service';
import { ShellyMqttService } from './devices/mqtt/service';
import { ShellySessionService } from './communication/session.service';
import { ShellyActionService } from './provider/action.service';
import { ShellyContactService } from './provider/contact.service';
import { ShellyHealthBook } from './provider/health';
import { ShellyDeviceProvider } from './provider/provider.service';
import { ShellyWatcherFactory } from './provider/watchers';
import { ShellyZigbeeController } from './zigbee/controller';
import { ShellyZigbeeService } from './zigbee/service';

// The host hands each plugin its PluginContext under this token. Recreate it
// locally (do not import the value) so the artifact has no runtime dependency on
// the SDK: Symbol.for() resolves against the process-global registry, so this is
// the exact same symbol the host registers.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

class ShellyPluginModule {}

const plugin: PluginBackendModule = {
  // The host creates/adopts the declared tables at load time (gated on PLUGIN_STORAGE).
  storage: shellyStorage,
  register(context: PluginContext): DynamicModule {
    return {
      module: ShellyPluginModule,
      controllers: [ShellyController, ShellyZigbeeController],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        DeviceRegistryService,
        ShellyProbeService,
        AddressClaims,
        DiscoveryService,
        ShellyHttpClient,
        ShellyDeviceApiService,
        DeviceCredentialsService,
        ShellyFirmwareService,
        ShellyLiveUpdatesService,
        ShellyMqttApiService,
        ShellyMqttService,
        ShellySessionService,
        ShellyHealthBook,
        ShellyWatcherFactory,
        ShellyContactService,
        ShellyActionService,
        ShellyDeviceProvider,
        ShellyZigbeeService,
      ],
    };
  },
};

export default plugin;
