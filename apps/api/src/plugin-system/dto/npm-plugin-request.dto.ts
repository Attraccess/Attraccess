import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ToBoolean } from '../../common/request-transformers';

export class AddPluginRegistryDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty()
  @IsString()
  url: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  token?: string | null;
}

export class DependencyConfirmationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  planToken?: string;
}

export class RemoveInstalledPluginDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  approvedDependants?: string[];

  @ApiPropertyOptional({
    description: "Also delete every removed plugin's data permanently. Off: the data is kept for a reinstall.",
  })
  @IsOptional()
  // Preserve the JSON value so global implicit conversion cannot turn "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  deleteData?: boolean;

  @ApiPropertyOptional({
    type: [String],
    description: 'The plugin names typed to confirm deleting protected data',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  confirmations?: string[];
}

/** Query of the DELETE removals: whether the plugin's data goes too, and the typed confirmation of protected data. */
export class PluginRemovalQueryDto {
  @ApiPropertyOptional({ description: "Also delete the plugin's data permanently. Off: it is kept for a reinstall." })
  @IsOptional()
  // Read from the raw query string: global implicit conversion would turn "false" into true (Boolean("false")).
  @ToBoolean()
  @IsBoolean()
  deleteData?: boolean;

  @ApiPropertyOptional({ description: 'The plugin name, typed to confirm deleting protected data' })
  @IsOptional()
  @IsString()
  @MaxLength(214)
  confirmation?: string;
}

export class InstallPluginDto extends DependencyConfirmationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  registryId?: string;

  @ApiPropertyOptional({
    description:
      'The version was offered by the host, not chosen by the admin (marketplace install). A `next` host then records `next` as requested spec, so the plugin keeps following that channel; a `latest` host records the version.',
  })
  @IsOptional()
  // Preserve the JSON value so global implicit conversion cannot turn "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  followHostChannel?: boolean;
}

export class ReplaceInstalledPluginDto extends DependencyConfirmationDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  approvedPermissionAdditions?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  // Preserve the JSON value so global implicit conversion cannot turn "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  approvedMajorVersion?: boolean;
}

export class UpdateInstalledPluginPolicyDto {
  @ApiProperty()
  @IsString()
  requestedSpec: string;

  @ApiProperty({ enum: ['inherit', 'off', 'patch', 'minor', 'follow'] })
  @IsIn(['inherit', 'off', 'patch', 'minor', 'follow'])
  updateOverride: 'inherit' | 'off' | 'patch' | 'minor' | 'follow';
}
