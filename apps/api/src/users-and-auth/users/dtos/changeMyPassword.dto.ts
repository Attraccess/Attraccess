import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class ChangeMyPasswordDto {
  @ApiProperty({ description: 'The password used until now' })
  @IsString()
  currentPassword!: string;

  @ApiProperty({
    description: 'The new password (validated server-side against the active password policy)',
    example: 'correct-horse-battery-staple-42',
  })
  @IsString()
  password!: string;

  @ApiProperty({
    description: 'The authenticator app code, when two-factor authentication is enabled',
    example: '123456',
    required: false,
  })
  @IsOptional()
  @IsString()
  twoFactorCode?: string;
}
