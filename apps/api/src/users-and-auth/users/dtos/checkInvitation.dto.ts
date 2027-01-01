import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class CheckInvitationDto {
  @IsString()
  @IsNotEmpty()
  @ApiProperty({ description: 'The token from the invitation link', example: '1234567890' })
  token: string;

  @IsEmail()
  @ApiProperty({ description: 'The email of the invite', example: 'john.doe@example.com' })
  email: string;
}

export class InvitationDto {
  @ApiProperty({ example: 'john.doe' })
  username: string;

  @ApiProperty({ example: 'john.doe@example.com' })
  email: string;
}
