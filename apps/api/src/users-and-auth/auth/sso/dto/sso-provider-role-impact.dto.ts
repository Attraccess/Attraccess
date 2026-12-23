import { ApiProperty } from '@nestjs/swagger';
import {
  DELETE_ROLES_REFUSALS,
  type DeleteRolesRefusal,
  type SsoRoleImpact,
} from '../../../rbac/sso-provider-roles.service';

export class SsoProviderRoleImpactDto implements SsoRoleImpact {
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
}
