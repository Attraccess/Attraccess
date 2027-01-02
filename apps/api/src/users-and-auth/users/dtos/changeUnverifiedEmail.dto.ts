import { IsEmail, IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { AccountCredentialsDto } from './accountCredentials.dto';

export class ChangeUnverifiedEmailDto extends AccountCredentialsDto {
  @IsEmail()
  @IsNotEmpty()
  @ApiProperty({
    description: 'The email address that should receive the activation link',
    example: 'jane@example.org',
  })
  newEmail: string;
}
