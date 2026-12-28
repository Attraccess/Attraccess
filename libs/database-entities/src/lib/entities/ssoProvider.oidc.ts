import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Exclude } from 'class-transformer';
import { SsoEmailLinking } from '@attraccess/application-models';
import { SSOProvider } from './ssoProvider.entity';

@Entity()
export class SSOProviderOIDCConfiguration {
  @PrimaryGeneratedColumn()
  @ApiProperty({
    description: 'The unique identifier of the provider',
    example: 1,
  })
  id!: number;

  @Column({ type: 'integer' })
  @ApiProperty({
    description: 'The ID of the SSO provider',
    example: 1,
  })
  ssoProviderId!: number;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The issuer of the provider',
    example: 'https://sso.csh.rit.edu/auth/realms/csh',
  })
  issuer!: string;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The authorization URL of the provider',
    example: 'https://sso.csh.rit.edu/auth/realms/csh/protocol/openid-connect/auth',
  })
  authorizationURL!: string;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The token URL of the provider',
    example: 'https://sso.csh.rit.edu/auth/realms/csh/protocol/openid-connect/token',
  })
  tokenURL!: string;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The user info URL of the provider',
    example: 'https://sso.csh.rit.edu/auth/realms/csh/protocol/openid-connect/userinfo',
  })
  userInfoURL!: string;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The client ID of the provider',
    example: '1234567890',
  })
  clientId!: string;

  @Column({ type: 'text' })
  @ApiProperty({
    description: 'The client secret of the provider',
    example: '1234567890',
    writeOnly: true,
  })
  @Exclude()
  clientSecret!: string;

  @Column({ type: 'simple-array', nullable: true })
  @ApiProperty({
    description:
      'Optional list of OIDC scopes to request. The `openid` scope is added automatically and does not need to be listed here.',
    example: ['email', 'profile'],
    required: false,
  })
  scopes!: string[] | null;

  @Column({ type: 'simple-array', nullable: true })
  @ApiProperty({
    description: 'Ordered list of claim paths to resolve the username',
    example: ['preferred_username', 'email', 'sub'],
    required: false,
  })
  usernameClaimPaths!: string[] | null;

  @Column({ type: 'simple-array', nullable: true })
  @ApiProperty({
    description: 'Ordered list of claim paths to resolve the email',
    example: ['email', 'emails[0].value', 'upn'],
    required: false,
  })
  emailClaimPaths!: string[] | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'Claim path to read the first name from (default given_name)',
    required: false,
    nullable: true,
    type: String,
  })
  firstNameClaimPath?: string | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({
    description: 'Claim path to read the last name from (default family_name)',
    required: false,
    nullable: true,
    type: String,
  })
  lastNameClaimPath?: string | null;

  @Column({ type: 'simple-array', nullable: true })
  @ApiProperty({
    description:
      'Ordered list of claim paths to read roles/groups/permissions from. When unset, the built-in defaults are read. When set, only these paths are read.',
    example: ['realm_access.roles', 'groups'],
    required: false,
    nullable: true,
  })
  roleClaimPaths?: string[] | null;

  // ponytail: keeps the legacy 'permissionMappings' DB column — renaming it would need a migration for zero gain
  @Column({ type: 'jsonb', nullable: true, name: 'permissionMappings' })
  @ApiProperty({
    description: 'Mapping between Attraccess role keys and IdP role/group claim values',
    required: false,
    nullable: true,
    type: Object,
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: {
      'resource-manager': ['attraccess_resources'],
      'user-manager': ['attraccess_admin'],
    },
  })
  roleMappings?: Record<string, string[]> | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({ description: 'Provider end-session endpoint', required: false, nullable: true })
  endSessionURL?: string | null;

  @Column({ type: 'text', nullable: true })
  @ApiProperty({ description: 'Trusted provider JWKS endpoint', required: false, nullable: true })
  jwksURL?: string | null;

  @Column({ type: 'simple-array', nullable: true })
  @ApiProperty({
    description: 'Allowed asymmetric ID/logout token signing algorithms; defaults to RS256',
    required: false,
    type: [String],
  })
  signingAlgorithms?: string[] | null;

  @Column({ type: 'integer', nullable: true })
  @ApiProperty({
    description:
      'Minutes between session-time permission re-syncs using the IdP refresh token; null or 0 disables re-sync',
    required: false,
    nullable: true,
    type: Number,
    example: 60,
  })
  permissionSyncTtlMinutes?: number | null;

  @Column({ type: 'text', default: SsoEmailLinking.OFF })
  @ApiProperty({
    description: 'Whether existing accounts are linked by an email address the provider confirmed',
    enum: SsoEmailLinking,
    enumName: 'SsoEmailLinking',
  })
  emailLinking!: SsoEmailLinking;

  @CreateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the user was created',
  })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  @ApiProperty({
    description: 'When the user was last updated',
  })
  updatedAt!: Date;

  @OneToOne(() => SSOProvider, (ssoProvider) => ssoProvider.oidcConfiguration)
  @JoinColumn({ name: 'ssoProviderId' })
  ssoProvider!: SSOProvider;
}
