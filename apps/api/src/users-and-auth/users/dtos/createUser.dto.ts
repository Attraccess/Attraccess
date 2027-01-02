import { IsBoolean, IsEmail, IsIn, IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { USER_NAME_MAX_LENGTH } from '../accounts/normalize-name';
import { UserNameInput } from './user-name-input.decorator';
import { AuthenticationType } from '@attraccess/application-models';

export class CreateUserDto {
  @ApiProperty({
    example: 'johndoe',
    description: 'The username for the new user',
  })
  @IsString()
  username: string;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    maxLength: USER_NAME_MAX_LENGTH,
    description: 'Optional first name',
  })
  @UserNameInput({ required: false })
  firstName?: string | null;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    maxLength: USER_NAME_MAX_LENGTH,
    description: 'Optional last name',
  })
  @UserNameInput({ required: false })
  lastName?: string | null;

  @ApiProperty({
    example: 'john.doe@example.com',
    description: 'The email address for the new user',
  })
  @IsEmail()
  email: string;

  @ApiProperty({
    description: 'The password for the new user (validated server-side against the active password policy)',
    example: 'correct-horse-battery-staple-42',
  })
  @IsString()
  password: string;

  @ApiProperty({
    description: 'The authentication strategy to use',
    enum: [AuthenticationType.LOCAL_PASSWORD],
    example: AuthenticationType.LOCAL_PASSWORD,
    enumName: 'AuthenticationType',
  })
  @IsIn([AuthenticationType.LOCAL_PASSWORD])
  strategy: AuthenticationType.LOCAL_PASSWORD;

  @ApiProperty({
    description:
      'Language of the page the account is created on. Stored for the account and used for its verification email, ' +
      'instead of the Accept-Language header.',
    enum: ['en', 'de'],
    required: false,
  })
  @IsOptional()
  @IsIn(['en', 'de'])
  locale?: 'en' | 'de';

  @ApiProperty({
    description:
      'When true, replaces the existing first-time-setup admin if setup is incomplete (exactly one user exists with an unverified email). Ignored otherwise.',
    example: false,
    required: false,
  })
  @IsOptional()
  @IsBoolean()
  overwriteFirstTimeAdmin?: boolean;
}
