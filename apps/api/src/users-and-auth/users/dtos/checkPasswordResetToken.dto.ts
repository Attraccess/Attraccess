import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class CheckPasswordResetTokenDto {
  @IsString()
  @IsNotEmpty()
  @ApiProperty({ description: 'The token from the reset link', example: '1234567890' })
  token: string;
}

const PASSWORD_RESET_TOKEN_STATUSES = ['usable', 'blockedAfterTwoFactorRecovery'] as const;

export type PasswordResetTokenStatus = (typeof PASSWORD_RESET_TOKEN_STATUSES)[number];

export class PasswordResetTokenStatusDto {
  @ApiProperty({ enum: PASSWORD_RESET_TOKEN_STATUSES })
  status: PasswordResetTokenStatus;
}
