import { ApiPropertyOptional, OmitType, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { UpdateServerSettingsDto } from './update-server-settings.dto';
import { UpdateSystemSettingsDto } from './update-system-settings.dto';

/** What the setup wizard asks about the server. */
export class FirstTimeSetupServerSettingsDto extends PickType(UpdateServerSettingsDto, [
  'licenseServerEnabled',
  'telemetryEnabled',
] as const) {}

/**
 * What can be stored without signing in while no user exists. The other server settings are left out: whom the server
 * trusts must not be decided by someone the administrator never sees.
 */
export class FirstTimeSetupSettingsDto extends OmitType(UpdateSystemSettingsDto, ['server'] as const) {
  @IsOptional()
  @ValidateNested()
  @Type(() => FirstTimeSetupServerSettingsDto)
  @ApiPropertyOptional({
    description: 'Whether this installation contacts the license server and sends telemetry',
    type: FirstTimeSetupServerSettingsDto,
  })
  server?: FirstTimeSetupServerSettingsDto;
}
