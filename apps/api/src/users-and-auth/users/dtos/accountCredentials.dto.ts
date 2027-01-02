import { IsNotEmpty, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/** Proves an account that cannot sign in yet. */
export class AccountCredentialsDto {
  @IsString()
  @IsNotEmpty()
  @ApiProperty({ description: 'Username or email address of the account, as entered at sign-in', example: 'jane' })
  identifier: string;

  @IsString()
  @IsNotEmpty()
  @ApiProperty({ description: 'The local password of the account', example: 'correct horse battery staple' })
  password: string;
}
