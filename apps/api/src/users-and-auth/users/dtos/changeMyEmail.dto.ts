import { ApiProperty } from '@nestjs/swagger';
import { IsEmail } from 'class-validator';
import { SelfIdentityCheckBodyDto } from '../../auth/identity-check/self-identity-check.dto';

export class ChangeMyEmailDto extends SelfIdentityCheckBodyDto {
  @ApiProperty({ description: 'The new email address', example: 'new.email@example.com' })
  @IsEmail()
  email!: string;
}
