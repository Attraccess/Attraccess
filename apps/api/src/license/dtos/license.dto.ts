import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LicenseDataDto {
  @ApiProperty({ description: 'Whether the license is valid' })
  valid!: boolean;

  @ApiPropertyOptional({ description: 'Reason for invalidity when not valid' })
  reason?: string;

  @ApiProperty({
    description: 'The raw payload as returned by the license server',
    type: 'string',
    isArray: true,
    example: ['attractap', 'sso'],
  })
  modules!: string[];

  @ApiPropertyOptional({
    description: 'Modules the license grants but an administrator switched off; they are not part of `modules`',
    type: 'string',
    isArray: true,
    example: ['billing'],
  })
  disabledModules?: string[];

  @ApiProperty({
    description: 'The raw payload as returned by the license server',
    type: 'object',
    additionalProperties: true,
  })
  usageLimits!: Record<string, number>;

  @ApiProperty({
    description: 'Whether the free community license is in use (private hobby use or a small, proven non-profit).',
    type: 'boolean',
  })
  isNonProfit!: boolean;
}
