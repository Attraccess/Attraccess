import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class LicenseModuleDto {
  @ApiProperty({ description: 'The key of the module in the license', example: 'billing' })
  module!: string;

  @ApiProperty({ description: 'Whether the module is switched on' })
  enabled!: boolean;
}

export class UpdateLicenseModuleDto {
  @ApiProperty({ description: 'Whether the module is switched on' })
  @IsBoolean()
  enabled!: boolean;
}
