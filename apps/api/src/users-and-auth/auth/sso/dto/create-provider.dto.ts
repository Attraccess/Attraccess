import { MAX_PERMISSION_SYNC_TTL_MINUTES, SsoEmailLinking, SSOProviderType } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  ValidateIf,
  ValidateNested,
  IsBoolean,
  IsEnum,
  IsInt,
  Max,
  Min,
} from 'class-validator';
import {
  IsCertificate,
  IsNameClaimPath,
  IsNotBlank,
  IsRolePathList,
  IsStoredStringList,
  IsStringArrayRecord,
} from './validators';

export class CreateOIDCConfigurationDto {
  @ApiProperty({
    description: 'Provider end-session endpoint (or use issuer discovery)',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  endSessionURL?: string | null;

  @ApiProperty({
    description: 'Trusted provider JWKS endpoint (or use issuer discovery)',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  jwksURL?: string | null;

  @ApiProperty({
    description: 'Allowed asymmetric ID/logout token algorithms; defaults to RS256',
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsStoredStringList()
  signingAlgorithms?: string[] | null;

  @ApiProperty({
    description:
      'Minutes between session-time permission re-syncs via the IdP refresh token. null or 0 disables re-sync.',
    required: false,
    nullable: true,
    type: Number,
    minimum: 0,
    maximum: MAX_PERMISSION_SYNC_TTL_MINUTES,
    example: 60,
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PERMISSION_SYNC_TTL_MINUTES)
  permissionSyncTtlMinutes?: number | null;

  @ApiProperty({
    description:
      'Links existing accounts without their password when the provider confirms the email address (email_verified): ' +
      'off, only accounts without SSO link, or also accounts linked to another SSO identity',
    required: false,
    enum: SsoEmailLinking,
    enumName: 'SsoEmailLinking',
  })
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(SsoEmailLinking)
  emailLinking?: SsoEmailLinking;

  @ApiProperty({
    description: 'The issuer of the provider',
    example: 'https://sso.example.com/auth/realms/example',
  })
  @IsNotBlank()
  issuer: string;

  @ApiProperty({
    description: 'The authorization URL of the provider',
    example: 'https://sso.example.com/auth/realms/example/protocol/openid-connect/auth',
  })
  @IsNotBlank()
  authorizationURL: string;

  @ApiProperty({
    description: 'The token URL of the provider',
    example: 'https://sso.example.com/auth/realms/example/protocol/openid-connect/token',
  })
  @IsNotBlank()
  tokenURL: string;

  @ApiProperty({
    description: 'The user info URL of the provider',
    example: 'https://sso.example.com/auth/realms/example/protocol/openid-connect/userinfo',
  })
  @IsNotBlank()
  userInfoURL: string;

  @ApiProperty({
    description: 'The client ID of the provider',
    example: 'attraccess-client',
  })
  @IsNotBlank()
  clientId: string;

  @ApiProperty({
    description: 'The client secret of the provider',
    example: 'client-secret',
  })
  @IsNotBlank()
  clientSecret: string;

  @ApiProperty({
    description: 'Optional list of OIDC scopes to request',
    example: ['openid', 'email', 'profile'],
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsStoredStringList()
  scopes?: string[] | null;

  @ApiProperty({
    description: 'Ordered list of claim paths to resolve the username',
    example: ['preferred_username', 'email', 'sub'],
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsStoredStringList()
  usernameClaimPaths?: string[] | null;

  @ApiProperty({
    description: 'Ordered list of claim paths to resolve the email',
    example: ['email', 'emails[0].value', 'upn'],
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsStoredStringList()
  emailClaimPaths?: string[] | null;

  @ApiProperty({
    description: 'Claim path to read the first name from; defaults to given_name',
    example: 'given_name',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsNameClaimPath()
  firstNameClaimPath?: string | null;

  @ApiProperty({
    description: 'Claim path to read the last name from; defaults to family_name',
    example: 'family_name',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsNameClaimPath()
  lastNameClaimPath?: string | null;

  @ApiProperty({
    description:
      'Ordered list of claim paths (lodash-style, e.g. `realm_access.roles`) to read roles/groups/permissions from. When unset, the defaults are read: permissions, roles, groups, realm_access.roles and resource_access.<clientId>.roles. When set, ONLY these paths are read.',
    required: false,
    nullable: true,
    type: [String],
    example: ['realm_access.roles', 'groups'],
  })
  @IsOptional()
  @IsRolePathList()
  roleClaimPaths?: string[] | null;

  @ApiProperty({
    description:
      'Maps any Attraccess role key (system-provided or user-defined) to the IdP role/group claim values that should grant it.',
    required: false,
    type: Object,
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { 'resource-manager': ['attraccess_resources'], 'my-custom-role': ['my_sso_group'] },
  })
  @IsOptional()
  @IsStringArrayRecord()
  roleMappings?: Record<string, string[]>;
}

export class CreateSAMLConfigurationDto {
  @ApiProperty({
    description: 'Identity Provider entity ID (not the Service Provider issuer)',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  idpIssuer?: string | null;

  @ApiProperty({ description: 'Identity Provider Single Logout endpoint', required: false, nullable: true })
  @IsOptional()
  @IsString()
  logoutURL?: string | null;

  @ApiProperty({
    description: 'Identity Provider SSO entry point URL',
    example: 'https://idp.example.com/realms/master/protocol/saml',
  })
  @IsNotBlank()
  entryPoint!: string;

  @ApiProperty({
    description: 'Service Provider issuer that IdP expects',
    example: 'https://api.attraccess.com',
  })
  @IsNotBlank()
  issuer!: string;

  @ApiProperty({
    description: 'Base64 encoded IdP certificate without PEM boundaries',
  })
  @IsCertificate()
  certificate!: string;

  @ApiProperty({
    description: 'Audience restriction to validate against, defaults to issuer when omitted',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsString()
  audience?: string | null;

  @ApiProperty({
    description:
      'Whether AuthnRequests should be signed by Attraccess. They are always signed while a logout URL is set.',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  signRequest?: boolean;

  @ApiProperty({
    description: 'Require signed assertions inside the response',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  wantAssertionsSigned?: boolean;

  @ApiProperty({
    description: 'Require the overall response to be signed',
    default: true,
  })
  @IsBoolean()
  @IsOptional()
  wantAuthnResponseSigned?: boolean;

  @ApiProperty({
    description: 'Force IdP to re-authenticate the subject',
    default: false,
  })
  @IsBoolean()
  @IsOptional()
  forceAuthn?: boolean;

  @ApiProperty({
    description: 'Ordered list of attribute keys to resolve email addresses from (first match wins)',
    required: false,
    nullable: true,
    isArray: true,
    type: String,
    example: ['email', 'urn:oid:1.2.840.113549.1.9.1'],
  })
  @IsOptional()
  @IsStoredStringList()
  emailAttributeKeys?: string[] | null;

  @ApiProperty({
    description: 'Attribute key to read the first name from; defaults to givenName and the givenname claim URI',
    example: 'givenName',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsNameClaimPath()
  firstNameClaimPath?: string | null;

  @ApiProperty({
    description: 'Attribute key to read the last name from; defaults to surname and the surname claim URI',
    example: 'surname',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsNameClaimPath()
  lastNameClaimPath?: string | null;

  @ApiProperty({
    description: 'Shared secret used to authorize SAML provisioning requests',
    required: false,
    writeOnly: true,
  })
  @IsOptional()
  @IsString()
  provisioningSecret?: string;

  @ApiProperty({
    description:
      'Attribute keys (matched case-insensitively) to read roles/groups from. When unset, the defaults are read: roles, role, groups, group, memberof and the Microsoft/ADFS group and role claim URIs. When set, ONLY these keys are read.',
    required: false,
    nullable: true,
    type: [String],
    example: ['roles', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role'],
  })
  @IsOptional()
  @IsRolePathList()
  roleAttributeKeys?: string[] | null;

  @ApiProperty({
    description:
      'Maps any Attraccess role key (system-provided or user-defined) to the SAML role/group attribute values that should grant it.',
    required: false,
    type: Object,
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { 'resource-manager': ['attraccess_resources'], 'my-custom-role': ['my_sso_group'] },
  })
  @IsOptional()
  @IsStringArrayRecord()
  roleMappings?: Record<string, string[]>;

  @ApiProperty({
    description: 'PEM encoded Service Provider certificate used when signing requests',
    required: false,
    nullable: true,
    type: String,
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  spSigningCertificate?: string | null;

  @ApiProperty({
    description: 'PEM encoded Service Provider private key used for signing requests (stored encrypted)',
    required: false,
    writeOnly: true,
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  spSigningPrivateKey?: string;
}

export class CreateSSOProviderDto {
  @ApiProperty({
    description: 'The name of the SSO provider',
    example: 'Company Keycloak',
  })
  @IsNotBlank()
  name: string;

  @ApiProperty({
    description: 'The type of SSO provider',
    enum: SSOProviderType,
    example: SSOProviderType.OIDC,
    enumName: 'SSOProviderType',
  })
  @IsString()
  @IsNotEmpty()
  type: SSOProviderType;

  @ApiProperty({
    description: 'The OIDC configuration for the provider',
    type: CreateOIDCConfigurationDto,
    required: false,
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CreateOIDCConfigurationDto)
  oidcConfiguration?: CreateOIDCConfigurationDto;

  @ApiProperty({
    description: 'The SAML configuration for the provider',
    required: false,
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CreateSAMLConfigurationDto)
  samlConfiguration?: CreateSAMLConfigurationDto;
}
