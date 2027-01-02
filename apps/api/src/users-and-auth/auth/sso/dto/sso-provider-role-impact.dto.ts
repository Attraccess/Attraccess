import { ApiProperty } from '@nestjs/swagger';
import type { KeptSsoUsers } from '../../../users/sso-provider-users.service';
import { DELETE_ROLES_REFUSALS, type DeleteRolesRefusal } from '../../../rbac/sso-provider-roles.service';
import type { SsoProviderDeletionResult, SsoProviderImpact } from '../providers/provider-administration.service';

class KeptSsoUsersDto implements KeptSsoUsers {
  @ApiProperty({ description: 'Your own account' })
  self: number;

  @ApiProperty({ description: 'Users with permissions you do not have' })
  missingPermissions: number;

  @ApiProperty({ description: 'Users with a running machine session' })
  activeSession: number;

  @ApiProperty({ description: 'The last administrator' })
  lastAdministrator: number;
}

class SsoRolesAfterUserDeletionDto {
  @ApiProperty({ description: 'Kept users who hold a role through this provider' })
  affectedUserCount: number;

  @ApiProperty({ enum: DELETE_ROLES_REFUSALS, nullable: true })
  deleteRolesRefusal: DeleteRolesRefusal | null;
}

export class SsoProviderDeletionResultDto implements SsoProviderDeletionResult {
  @ApiProperty({ description: 'Users of the provider whose accounts stay' })
  keptUsers: number;

  @ApiProperty({ description: 'Users of the provider that were deleted' })
  deletedUsers: number;

  @ApiProperty({
    type: KeptSsoUsersDto,
    description: 'Why accounts were kept although userHandling was "delete"; all zero otherwise',
  })
  keptReasons: KeptSsoUsersDto;

  @ApiProperty({
    description:
      'Whether the kept users are sent an email with a link to set a password. Disabled accounts never are. When ' +
      'false, set their passwords by hand.',
  })
  emailSent: boolean;
}

export class SsoProviderRoleImpactDto implements SsoProviderImpact {
  @ApiProperty({ description: 'Users who are not deleted and hold a role through this provider' })
  affectedUserCount: number;

  @ApiProperty({
    description:
      'True when role assignments of this provider exist, those of deleted accounts included. Deleting the provider then needs roleHandling.',
  })
  hasRoleAssignments: boolean;

  @ApiProperty({
    description:
      'Why you may not delete the roles (roleHandling=delete); null when you may. Keeping them is always allowed.',
    enum: DELETE_ROLES_REFUSALS,
    nullable: true,
  })
  deleteRolesRefusal: DeleteRolesRefusal | null;

  @ApiProperty({ description: 'Users who sign in with this provider. Deleting it then needs userHandling.' })
  linkedUserCount: number;

  @ApiProperty({ description: 'Your own account signs in with this provider' })
  ownAccountLinked: boolean;

  @ApiProperty({ description: 'Whether email is set up, so freed users can be sent a link to set a password' })
  emailConfigured: boolean;

  @ApiProperty({ description: 'You may delete the users (users.delete)' })
  mayDeleteUsers: boolean;

  @ApiProperty({ description: 'Linked users that userHandling=delete deletes' })
  deletableUserCount: number;

  @ApiProperty({ type: KeptSsoUsersDto, description: 'Linked users that userHandling=delete keeps, by reason' })
  keptUsers: KeptSsoUsersDto;

  @ApiProperty({
    type: SsoRolesAfterUserDeletionDto,
    description: 'The roles to decide about with userHandling=delete',
  })
  afterUserDeletion: SsoRolesAfterUserDeletionDto;
}
