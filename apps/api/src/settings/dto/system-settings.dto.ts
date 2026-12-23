import { ApiProperty } from '@nestjs/swagger';
import { AppSettingsDto } from './app-settings.dto';
import { ServerSettingsDto } from './server-settings.dto';
import { SmtpSettingsDto } from './smtp-settings.dto';

export class SystemSettingsDto {
  @ApiProperty({ description: 'Application settings', type: AppSettingsDto })
  app!: AppSettingsDto;

  @ApiProperty({ description: 'SMTP settings', type: SmtpSettingsDto })
  smtp!: SmtpSettingsDto;

  @ApiProperty({ description: 'Addresses, limits and connections of the server', type: ServerSettingsDto })
  server!: ServerSettingsDto;
}
