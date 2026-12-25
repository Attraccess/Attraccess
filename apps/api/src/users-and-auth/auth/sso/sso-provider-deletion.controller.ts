import { SsoRoleHandling, SsoUserHandling } from '@attraccess/application-models';
import { Auth, AuthenticatedRequest, AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Controller, Delete, Get, Param, ParseEnumPipe, ParseIntPipe, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditOriginOf } from '../../../audit/recorder/audit-event';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../../license/license-refused.exception';
import { LicenseModuleType } from '../../../license/license.service';
import { RequiresLicense } from '../../../license/require-license.decorator';
import { SsoProviderDeletionResultDto, SsoProviderRoleImpactDto } from './dto/sso-provider-role-impact.dto';
import { SsoProviderAdministrationService } from './providers/provider-administration.service';

const ID_PARAM = { name: 'id', type: 'number', description: 'The ID of the SSO provider' };
const FORBIDDEN = `Forbidden - Insufficient permissions, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`;

/** Deleting an SSO provider, and what that does to its users and the roles it gave. */
@ApiTags('Authentication')
@Controller('auth/sso')
@RequiresLicense(LicenseModuleType.SSO)
export class SsoProviderDeletionController {
  constructor(private readonly providers: SsoProviderAdministrationService) {}

  @Get('providers/:id/role-impact')
  @Auth('system.sso.manage')
  @ApiOperation({
    summary: 'Get what deleting an SSO provider means for its users and their roles',
    operationId: 'getSSOProviderRoleImpact',
  })
  @ApiParam(ID_PARAM)
  @ApiResponse({ status: 200, type: SsoProviderRoleImpactDto })
  @ApiResponse({ status: 403, description: FORBIDDEN })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  async getRoleImpact(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<SsoProviderRoleImpactDto> {
    return this.providers.getImpact(id, request.user as AuthenticatedUser);
  }

  @Delete('providers/:id')
  @Auth('system.sso.manage')
  @ApiOperation({
    summary: 'Delete an SSO provider',
    // the codes stand here as well as at the responses: a generated MCP tool carries only this text
    description:
      'Call getSSOProviderRoleImpact first and ask the user what happens to the users and roles. Refused without ' +
      'changing anything: 409 SSO_USER_HANDLING_REQUIRED (users sign in with the provider: send userHandling), 409 ' +
      'SSO_ROLE_HANDLING_REQUIRED (roles from it are assigned: send roleHandling), 409 SSO_SELF_LOCKOUT (your own ' +
      'account signs in with it and email is not set up: set up email or use another administrator account), 403 ' +
      'MISSING_USER_DELETE, MISSING_ROLE_MANAGEMENT or ROLES_EXCEED_OWN_PERMISSIONS (you may not delete the users or ' +
      'the roles). The answer says how many users were kept, and why.',
    operationId: 'deleteOneSSOProvider',
  })
  @ApiParam(ID_PARAM)
  @ApiQuery({
    name: 'roleHandling',
    required: false,
    enum: SsoRoleHandling,
    description:
      'What happens to the roles users got from this provider. "convert": they stay as manually assigned roles. ' +
      '"delete": they are removed (needs users.roles.manage and every permission of those roles; the last ' +
      'administrator keeps the role). Required when getSSOProviderRoleImpact answers hasRoleAssignments: true. If its ' +
      'affectedUserCount is above 0, ask the user which one they want; if it is 0, only deleted accounts hold roles ' +
      'and "convert" is fine. With userHandling=delete only the accounts that are kept count ' +
      '(getSSOProviderRoleImpact afterUserDeletion).',
  })
  @ApiQuery({
    name: 'userHandling',
    required: false,
    enum: SsoUserHandling,
    description:
      'What happens to the users who sign in with this provider. "keep": their link is removed and they get an email ' +
      'with a link to set a password. "delete": their accounts are deleted, which cannot be undone (needs ' +
      'users.delete; your own account, the last administrator, users with permissions you lack and users with a ' +
      'running session are kept and treated like "keep"). Required when getSSOProviderRoleImpact answers ' +
      'linkedUserCount above 0: ask the user which one they want.',
  })
  @ApiResponse({ status: 200, description: 'The SSO provider has been deleted', type: SsoProviderDeletionResultDto })
  @ApiResponse({ status: 400, description: 'Invalid roleHandling or userHandling' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - Insufficient permissions. The message `MISSING_ROLE_MANAGEMENT` or `ROLES_EXCEED_OWN_PERMISSIONS` ' +
      `says you may not delete the roles, \`MISSING_USER_DELETE\` that you may not delete the users. ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  @ApiResponse({
    status: 409,
    description:
      'SSO_USER_HANDLING_REQUIRED: users sign in with the provider and userHandling is missing. ' +
      'SSO_SELF_LOCKOUT: your own account signs in with it and email is not set up (set up email, or use another ' +
      'administrator account). SSO_ROLE_HANDLING_REQUIRED: roles from the provider are still assigned (deleted ' +
      'accounts count too) and roleHandling is missing.',
  })
  async deleteOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Query('roleHandling', new ParseEnumPipe(SsoRoleHandling, { optional: true })) roleHandling?: SsoRoleHandling,
    @Query('userHandling', new ParseEnumPipe(SsoUserHandling, { optional: true })) userHandling?: SsoUserHandling,
  ): Promise<SsoProviderDeletionResultDto> {
    return this.providers.delete(id, request.user as AuthenticatedUser, auditOriginOf(request), {
      roleHandling,
      userHandling,
    });
  }
}
