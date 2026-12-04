import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUrl, MaxLength, MinLength, ValidateIf } from 'class-validator';

/** Allow URLs without TLD (e.g. http://localhost:3000) for development. */
const urlOptions = { require_tld: false };

export class UpdateAppSettingsDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(['en', 'de'])
  @ApiPropertyOptional({ description: 'Default language used throughout the system', enum: ['en', 'de'] })
  defaultLanguage?: 'en' | 'de';

  @IsOptional()
  @IsUrl(urlOptions)
  @ApiPropertyOptional({
    description: 'Application URL used for redirects, links, and API callbacks.',
    example: 'https://attraccess.example.com',
  })
  url?: string | null;

  @IsOptional()
  @IsUrl(urlOptions)
  @ApiPropertyOptional({
    description: 'Public URL used for external callbacks. Set to null to clear it.',
    example: 'https://public.example',
    nullable: true,
  })
  publicInternetUrl?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(16384)
  @ApiPropertyOptional({
    description: 'Replaces all stored license keys with this one key. Add further keys under /license-keys.',
    example: 'LICENSE_KEY',
  })
  licenseKey?: string;
}
