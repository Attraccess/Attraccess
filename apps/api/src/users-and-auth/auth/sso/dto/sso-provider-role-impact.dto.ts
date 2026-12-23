import { ApiProperty } from '@nestjs/swagger';
import type { DeleteRolesRefusal, SsoRoleImpact } from '../../../rbac/sso-provider-roles.service';

const REFUSALS: DeleteRolesRefusal[] = ['MISSING_ROLE_MANAGEMENT', 'ROLES_EXCEED_OWN_PERMISSIONS'];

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
    enum: REFUSALS,
    nullable: true,
  })
  deleteRolesRefusal: DeleteRolesRefusal | null;
}
