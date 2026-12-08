import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { DEFAULT_LEVELS, validLevels, type BatteryLevels } from './decision';

const SETTINGS_ROW_ID = 1;

export class InvalidBatteryLevelsError extends Error {}

/**
 * The battery notification levels of the Matter settings form (D10): stored once, defaults until saved. Read once and
 * kept in memory, since every battery report is judged against them; saving them here replaces the kept ones.
 */
@Injectable()
export class MatterBatterySettingsService {
  private cached: Promise<BatteryLevels> | null = null;

  constructor(@Inject(PLUGIN_CONTEXT) private readonly context: PluginContext) {}

  levels(): Promise<BatteryLevels> {
    this.cached ??= this.read().catch((error: unknown) => {
      // Read again next time: a failed read is not kept.
      this.cached = null;
      throw error;
    });
    return this.cached;
  }

  private async read(): Promise<BatteryLevels> {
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
    this.cached = Promise.resolve({ ...levels });
    return levels;
  }
}
