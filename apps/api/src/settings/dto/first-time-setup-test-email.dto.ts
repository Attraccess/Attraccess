import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDefined, IsEmail, IsIn, IsObject, Matches, ValidateNested } from 'class-validator';
import { UpdateSmtpSettingsDto } from './update-smtp-settings.dto';

export const TEST_EMAIL_LANGUAGES = ['en', 'de'] as const;

export class FirstTimeSetupTestEmailDto {
  @IsDefined()
  // An empty list would pass as valid settings without a single one in it.
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateSmtpSettingsDto)
  @ApiProperty({
    description: 'The mail settings to try. They are not stored. A missing password means the stored one.',
    type: UpdateSmtpSettingsDto,
  })
  smtp!: UpdateSmtpSettingsDto;

  @IsEmail()
  // A quoted local part may hold separators: exactly one plain address is allowed.
  @Matches(/^[^\s",;:<>()]+$/, { message: 'recipient must be one email address' })
  @ApiProperty({ description: 'The one address that gets the test email.', example: 'admin@example.com' })
  recipient!: string;

  @IsIn(TEST_EMAIL_LANGUAGES)
  @ApiProperty({ description: 'The language of the test email.', enum: TEST_EMAIL_LANGUAGES })
  language!: (typeof TEST_EMAIL_LANGUAGES)[number];
}
