import { Auth } from '@attraccess/plugins-backend-sdk';
import { BadRequestException, Body, Controller, Get, Inject, Put } from '@nestjs/common';
import { z } from 'zod';
import { MATTER_OPERATIONS } from '../permissions';
import type { BatteryLevels } from './decision';
import { InvalidBatteryLevelsError, MatterBatterySettingsService } from './settings.service';

const levelsSchema = z.strictObject({
  warningPercent: z.number().int().min(1).max(100),
  criticalPercent: z.number().int().min(1).max(99),
});

/** The battery notification levels of the Matter settings form. */
@Controller('matter/battery-settings')
export class MatterBatterySettingsController {
  constructor(@Inject(MatterBatterySettingsService) private readonly settings: MatterBatterySettingsService) {}

  @Auth(...MATTER_OPERATIONS.connectionSettings)
  @Get()
  get(): Promise<BatteryLevels> {
    return this.settings.levels();
  }

  @Auth(...MATTER_OPERATIONS.connectionSave)
  @Put()
  async put(@Body() body: unknown): Promise<BatteryLevels> {
    const parsed = levelsSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((issue) => issue.message));
    try {
      return await this.settings.save(parsed.data);
    } catch (error) {
      if (error instanceof InvalidBatteryLevelsError) throw new BadRequestException([error.message]);
      throw error;
    }
  }
}
