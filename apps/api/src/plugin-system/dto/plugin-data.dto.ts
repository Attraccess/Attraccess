import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { PluginDataSummary } from '../plugin-data.service';

export class PluginDataProtectionReasonDto {
  @ApiProperty()
  en: string;
  @ApiProperty()
  de: string;
}

/** The data the host keeps for a plugin: its storage tables, readers and BLE endpoints. */
export class PluginDataSummaryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The plugin name; null for leftover rows whose plugin the host cannot name',
  })
  pluginName: string | null;
  @ApiProperty({ description: 'The plugin id (for an unnamed leftover: the id its rows carry)' })
  pluginId: string;
  @ApiProperty()
  installed: boolean;
  @ApiProperty({ type: [String], description: 'The recorded storage tables of the plugin' })
  tables: string[];
  @ApiProperty()
  readers: number;
  @ApiProperty()
  bleEndpoints: number;
  @ApiProperty()
  hasData: boolean;
  @ApiProperty({ description: 'Deleting the data needs the plugin name typed as confirmation' })
  protected: boolean;
  @ApiProperty({ type: PluginDataProtectionReasonDto, nullable: true })
  protectionReason: PluginDataProtectionReasonDto | null;
  @ApiProperty({
    description: 'The plugin may keep tables the host has no record of (a refused plugin): its data cannot be deleted',
  })
  storageUnknown: boolean;
}

/** The response shape of a summary: what deleting the data covers (its ids and record) stays inside the host. */
export function toPluginDataSummaryDto(summary: PluginDataSummary): PluginDataSummaryDto {
  return {
    pluginName: summary.pluginName,
    pluginId: summary.pluginId,
    installed: summary.installed,
    tables: [...summary.tables],
    readers: summary.readers,
    bleEndpoints: summary.bleEndpoints,
    hasData: summary.hasData,
    protected: summary.protected,
    protectionReason: summary.protectionReason ? { ...summary.protectionReason } : null,
    storageUnknown: summary.storageUnknown,
  };
}

export class PluginRemovalResultDto {
  @ApiProperty()
  ok: boolean;
  @ApiProperty({
    type: [String],
    description:
      'Plugins whose data could not be deleted completely; what is left is listed under the data of removed plugins',
  })
  dataDeletionIncomplete: string[];
}

export class DeleteRemovedPluginDataDto {
  @ApiPropertyOptional({ description: 'The plugin name, typed to confirm deleting protected data' })
  @IsOptional()
  @IsString()
  @MaxLength(214)
  confirmation?: string;
}
