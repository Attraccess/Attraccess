import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { DEFAULT_LEVELS, validLevels, type BatteryLevels } from './decision';

const SETTINGS_ROW_ID = 1;

export class InvalidBatteryLevelsError extends Error {}

/** The battery notification levels of the Matter settings form (D10): stored once, defaults until saved. */
@Injectable()
export class MatterBatterySettingsService {
  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  async levels(): Promise<BatteryLevels> {
    const row = await matterStorage(this.context).tables.batterySettings.get(SETTINGS_ROW_ID);
    return row ? { warningPercent: row.warningPercent, criticalPercent: row.criticalPercent } : DEFAULT_LEVELS;
  }

  async save(levels: BatteryLevels): Promise<BatteryLevels> {
    if (!validLevels(levels)) {
      throw new InvalidBatteryLevelsError(
        'The critical level must be above 0 and below the warning level, at most 100.',
      );
    }
    await matterStorage(this.context).tables.batterySettings.upsert(
      { id: SETTINGS_ROW_ID, ...levels, updatedAt: new Date().toISOString() },
      { conflictOn: ['id'], update: ['warningPercent', 'criticalPercent', 'updatedAt'] },
    );
    return levels;
  }
}
