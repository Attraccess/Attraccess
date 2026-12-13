import type { PluginDevicesContext } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import { DeviceProviderRegistry } from '../../devices/provider-registry.service';
import type { PluginHostRefs } from '../runtime/host-contexts';

const logger = new Logger('PluginDevices');

/** Lets a plugin offer its devices under its own name: what saved flow nodes store as their provider. */
export const createPluginDevicesContext = (pluginName: string, host: PluginHostRefs): PluginDevicesContext => ({
  register: (provider) => host.get(DeviceProviderRegistry).register(pluginName, provider),
});

/** A plugin that stops offers no devices any more, whether or not it said so. Without host refs it never did. */
export function removePluginDevices(moduleRef: ModuleRef | null, pluginName: string): void {
  if (!moduleRef) return;
  try {
    moduleRef.get(DeviceProviderRegistry, { strict: false }).remove(pluginName);
  } catch (error) {
    logger.warn(`The devices of the plugin ${pluginName} could not be removed: ${(error as Error).message}`);
  }
}
