import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import {
  COMMERCIAL_LICENSE_KIND,
  DEVELOPMENT_LICENSE_KIND,
  LicenseKeyKind,
  LicenseKeySource,
  NON_PROFIT_LICENSE_KIND,
} from '../license.service';

export class LicenseKeyDto {
  @ApiProperty({ description: 'Non-secret fingerprint of the key, used to remove it', example: '9f2c1a4b7d03' })
  id!: string;

  @ApiProperty({
    enum: [NON_PROFIT_LICENSE_KIND, COMMERCIAL_LICENSE_KIND, DEVELOPMENT_LICENSE_KIND],
    description: '`development`: signed with the public TEST key, which only development builds accept.',
  })
  kind!: LicenseKeyKind;

  @ApiProperty({
    enum: ['manual', 'managed', 'development'],
    description:
      'Manual keys were entered by an administrator. Managed keys come from the license server. Development keys were set by `pnpm serve --license` (development builds only).',
  })
  source!: LicenseKeySource;

  @ApiPropertyOptional({ description: "The license server's id of the license behind a managed key" })
  licenseId?: string;

  @ApiProperty({ description: 'Whether this key verifies. An invalid key grants nothing.' })
  valid!: boolean;

  @ApiPropertyOptional({ description: 'Why the key is not valid', example: 'Expired' })
  reason?: string;

  @ApiProperty({ type: 'string', isArray: true, description: 'Modules this key grants', example: ['reservations'] })
  modules!: string[];

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    description:
      'The usage limits this key sets; a limit it leaves out it says nothing about. A null (infinite), 0 or -1 value means unlimited.',
  })
  usageLimits!: Record<string, number>;

  @ApiPropertyOptional({ description: 'When the key expires, if it states an expiry', format: 'date-time' })
  expiresAt?: string;
}

export class AddLicenseKeyDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(16384)
  @ApiProperty({
    description: 'The license key. It is stored encrypted and never returned.',
    format: 'password',
    writeOnly: true,
  })
  key!: string;
}
