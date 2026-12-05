import { ApiProperty } from '@nestjs/swagger';

export class AppSettingsDto {
  @ApiProperty({
    description: 'The application URL used for redirects, links, and API callbacks.',
    example: 'https://attraccess.example.com',
    nullable: true,
  })
  url!: string | null;

  @ApiProperty({
    description: 'Optional public URL used for external callbacks (e.g., SumUp).',
    example: 'https://public.example',
    nullable: true,
  })
  publicInternetUrl!: string | null;

  @ApiProperty({
    description: 'Whether at least one license key is stored.',
    example: true,
  })
  licenseKeyConfigured!: boolean;

  @ApiProperty({ description: 'Default system language', enum: ['en', 'de'], example: 'de' })
  defaultLanguage!: 'en' | 'de';
}
