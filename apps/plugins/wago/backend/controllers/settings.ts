/** The one settings row: the default MQTT server and the topic prefix. */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PluginStorageUniqueViolation } from '@attraccess/plugins-backend-sdk';
import { normalizeOperationalPrefix } from '../protocol/index';
import type { KeyedLock, WagoCore } from './core';
import type { WagoSettings } from './settings.entity';

export class WagoSettingsStore {
  constructor(
    private readonly core: WagoCore,
    /** Held while a controller is claimed, which fixes the prefix. */
    private readonly claimConfiguration: KeyedLock,
    private readonly changed: () => Promise<void>,
  ) {}

  async setSettings(serverId?: number | null, operationalPrefix?: string): Promise<WagoSettings> {
    if (serverId !== undefined && serverId !== null && !(await this.core.context.getMqttServerConfig(serverId)))
      throw new NotFoundException(`MQTT server ${serverId} not found`);
    const save = async (): Promise<WagoSettings> => {
      const settings = await this.get();
      const patch: Partial<Pick<WagoSettings, 'defaultMqttServerId' | 'operationalPrefix'>> = {};
      if (serverId !== undefined) patch.defaultMqttServerId = serverId;
      if (operationalPrefix !== undefined) {
        const normalizedPrefix = normalizeOperationalPrefix(operationalPrefix);
        if (normalizedPrefix !== settings.operationalPrefix) {
          if (await this.core.tables.controllers.count({ trustState: 'claimed' }))
            throw new ConflictException('operational MQTT prefix cannot change after a controller has been claimed');
          patch.operationalPrefix = normalizedPrefix;
        }
      }
      if (Object.keys(patch).length) await this.core.tables.settings.update({ id: settings.id }, patch);
      return { ...settings, ...patch };
    };
    const settings = operationalPrefix === undefined ? await save() : await this.claimConfiguration.run(0, save);
    await this.changed();
    return settings;
  }

  async get(): Promise<WagoSettings> {
    const table = this.core.tables.settings;
    const settings = await table.get(1);
    if (settings) return settings;
    try {
      return await table.insert({ id: 1, defaultMqttServerId: null, operationalPrefix: 'attraccess/wago' });
    } catch (error) {
      // Another caller created the single settings row first.
      if (!(error instanceof PluginStorageUniqueViolation)) throw error;
      const existing = await table.get(1);
      if (!existing) throw error;
      return existing;
    }
  }
}
