import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsObject, IsOptional, ValidateNested } from 'class-validator';
import { UpdateAppSettingsDto } from './update-app-settings.dto';
import { UpdateServerSettingsDto } from './update-server-settings.dto';
import { UpdateSmtpSettingsDto } from './update-smtp-settings.dto';

export class UpdateSystemSettingsDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateAppSettingsDto)
  @ApiPropertyOptional({ description: 'Application settings update', type: UpdateAppSettingsDto })
  app?: UpdateAppSettingsDto;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateSmtpSettingsDto)
  @ApiPropertyOptional({ description: 'SMTP settings update', type: UpdateSmtpSettingsDto })
  smtp?: UpdateSmtpSettingsDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateServerSettingsDto)
  @ApiPropertyOptional({
    description: 'Update of the addresses, limits and connections of the server',
    type: UpdateServerSettingsDto,
  })
  server?: UpdateServerSettingsDto;
}
