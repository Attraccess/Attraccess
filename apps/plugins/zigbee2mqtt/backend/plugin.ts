// Zigbee2MQTT plugin — backend half.
//
// Connects to one or more Zigbee2MQTT installations through the host's MQTT servers and offers their devices and
// groups through `context.devices` (see provider/provider.service.ts). It has no flow nodes and no device pages of its
// own. Zigbee2MQTT stays the owner of the Zigbee network; the plugin keeps only the connections, the last device list
// of each (without values) and its settings.
import type { PluginBackendModule, PluginContext } from '@attraccess/plugins-backend-sdk';
import { DynamicModule } from '@nestjs/common';
import { ZIGBEE_AUDIT_DOMAIN } from './audit';
import { BridgesService } from './bridge/bridges.service';
import { DEFAULT_TIMINGS, TIMINGS } from './bridge/timings';
import { Zigbee2MqttController } from './controller';
import { FirmwareService } from './features/firmware.service';
import { Zigbee2MqttDeviceProvider } from './provider/provider.service';
import { zigbeeStorage } from './storage';

// Symbol.for() resolves against the process-global registry: the same symbol the host registers, without a runtime
// dependency on the SDK.
const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

class Zigbee2MqttPluginModule {}

const plugin: PluginBackendModule = {
  storage: zigbeeStorage,
  auditDomains: [ZIGBEE_AUDIT_DOMAIN],
  register(context: PluginContext): DynamicModule {
    return {
      module: Zigbee2MqttPluginModule,
      controllers: [Zigbee2MqttController],
      providers: [
        { provide: PLUGIN_CONTEXT, useValue: context },
        { provide: TIMINGS, useValue: DEFAULT_TIMINGS },
        BridgesService,
        FirmwareService,
        Zigbee2MqttDeviceProvider,
      ],
    };
  },
};

export default plugin;
