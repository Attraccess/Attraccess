import { SSOProviderType } from '@attraccess/application-models';
import { ApiProperty } from '@nestjs/swagger';
import { DELETE_ROLES_REFUSALS, type DeleteRolesRefusal } from '../../rbac/sso-provider-roles.service';
import type { SsoDisconnectResult, UserSsoLink } from '../sso-disconnect.service';

export class SsoLinkRoleDto {
  @ApiProperty({ description: 'Stable key of the role, to translate system roles by' })
  key: string;

  @ApiProperty()
  name: string;
}

export class UserSsoLinkDto implements UserSsoLink {
  @ApiProperty({ description: 'Whether the user signs in with an SSO provider' })
  linked: boolean;

  @ApiProperty({ type: Number, nullable: true })
  providerId: number | null;

  @ApiProperty({ enum: SSOProviderType, enumName: 'SSOProviderType', nullable: true })
  providerType: SSOProviderType | null;

  @ApiProperty({ description: 'The provider of the link no longer exists: the user cannot sign in with it' })
  providerDeleted: boolean;

  @ApiProperty({ type: [SsoLinkRoleDto], description: 'The roles the user holds through the provider' })
  roles: SsoLinkRoleDto[];

  @ApiProperty({
    description: 'Why you may not remove those roles (roleHandling=delete); null when you may.',
    enum: DELETE_ROLES_REFUSALS,
    nullable: true,
  })
  deleteRolesRefusal: DeleteRolesRefusal | null;

  @ApiProperty({ description: 'Whether email is set up, so a link to set a password can be sent' })
  emailConfigured: boolean;
}

export class SsoDisconnectResultDto implements SsoDisconnectResult {
  @ApiProperty({ description: 'Whether the user is sent the email with a link to set a password' })
  emailSent: boolean;

  @ApiProperty({ description: 'The last administrator kept the role although removal was chosen' })
  administratorKept: boolean;

  @ApiProperty({
    description:
      'The user is disconnected, but ending their sessions failed. Setting a password for them ends the sessions.',
  })
  sessionsLeftOpen: boolean;
}
