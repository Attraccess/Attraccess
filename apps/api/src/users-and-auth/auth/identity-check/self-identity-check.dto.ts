import { SSOProviderType } from '@attraccess/application-models';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsObject, IsOptional, IsString, ValidateNested } from 'class-validator';

/** How someone who is signed in proves again who they are. */
export enum SelfIdentityCheckMethod {
  PASSWORD = 'password',
  PASSKEY = 'passkey',
  SSO = 'sso',
}

export enum SelfIdentityCheckRequirement {
  /** One of the offered methods has to be passed. */
  REQUIRED = 'required',
  /** The account is linked to a sign-in provider that cannot be used, and has nothing else to check. */
  NOT_REQUIRED = 'not_required',
  /** The account has no sign-in method at all: it needs a password first. */
  UNAVAILABLE = 'unavailable',
}

export class SelfIdentityCheckDto {
  @ApiProperty({
    description: 'The method used, one of those GET /users/me/identity-check offers',
    enum: SelfIdentityCheckMethod,
    enumName: 'SelfIdentityCheckMethod',
  })
  @IsEnum(SelfIdentityCheckMethod)
  method!: SelfIdentityCheckMethod;

  @ApiProperty({ description: 'The current password (method password)', required: false })
  @IsOptional()
  @IsString()
  currentPassword?: string;

  @ApiProperty({
    description: 'The authenticator app code (method password, when two-factor authentication is enabled)',
    example: '123456',
    required: false,
  })
  @IsOptional()
  @IsString()
  twoFactorCode?: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description:
      'The AuthenticationResponseJSON of the browser for the options of this check (method passkey). ' +
      'The method sso needs no data: the server remembers the confirmed sign-in.',
  })
  @IsOptional()
  @IsObject()
  passkeyResponse?: Record<string, unknown>;
}

/** A request body that carries nothing but the identity check. */
export class SelfIdentityCheckBodyDto {
  @ApiProperty({ description: 'Proof of who is asking', type: SelfIdentityCheckDto, required: false })
  @IsOptional()
  @ValidateNested()
  @Type(() => SelfIdentityCheckDto)
  identityCheck?: SelfIdentityCheckDto;
}

export class SelfIdentityCheckProviderDto {
  @ApiProperty({ description: 'The ID of the SSO provider', example: 1 })
  id!: number;

  @ApiProperty({ description: 'The protocol of the provider', enum: SSOProviderType, enumName: 'SSOProviderType' })
  type!: SSOProviderType;

  @ApiProperty({ description: 'The display name of the provider', example: 'Keycloak' })
  name!: string;
}

export class SelfIdentityCheckOptionsDto {
  @ApiProperty({
    description: 'Whether sensitive changes of the own account need an identity check',
    enum: SelfIdentityCheckRequirement,
    enumName: 'SelfIdentityCheckRequirement',
  })
  requirement!: SelfIdentityCheckRequirement;

  @ApiProperty({
    description: 'The methods the user may choose from',
    enum: SelfIdentityCheckMethod,
    enumName: 'SelfIdentityCheckMethod',
    isArray: true,
  })
  methods!: SelfIdentityCheckMethod[];

  @ApiProperty({ description: 'Whether the password method also needs an authenticator app code', example: false })
  twoFactorCodeRequired!: boolean;

  @ApiProperty({ description: 'Whether the account signs in through SSO and so has no password here', example: false })
  isSsoUser!: boolean;

  @ApiProperty({
    description: 'The provider to sign in at again (method sso)',
    type: SelfIdentityCheckProviderDto,
    nullable: true,
  })
  ssoProvider!: SelfIdentityCheckProviderDto | null;

  @ApiProperty({
    description: 'Whether the user just signed in at the provider again, so the method sso can be used now',
    example: false,
  })
  ssoConfirmed!: boolean;
}
