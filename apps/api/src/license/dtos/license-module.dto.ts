import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';

export class LicenseModuleDto {
  @ApiProperty({ description: 'The key of the module in the license', example: 'billing' })
  module!: string;

  @ApiProperty({ description: 'Whether the module is switched on' })
  enabled!: boolean;

  @ApiProperty({ description: 'Whether switching the module loads or unloads a plugin, which restarts the server' })
  restartsServer!: boolean;
}

export class UpdateLicenseModuleDto {
  @ApiProperty({ description: 'Whether the module is switched on' })
  // The raw value: the global implicit conversion would turn the string "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  enabled!: boolean;
}
