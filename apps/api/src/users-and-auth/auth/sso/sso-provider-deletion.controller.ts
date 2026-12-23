import { SsoRoleHandling } from '@attraccess/application-models';
import { Auth, AuthenticatedRequest, AuthenticatedUser } from '@attraccess/plugins-backend-sdk';
import { Controller, Delete, Get, Param, ParseEnumPipe, ParseIntPipe, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LICENSE_REFUSAL_RESPONSE_DESCRIPTION } from '../../../license/license-refused.exception';
import { LicenseModuleType } from '../../../license/license.service';
import { RequiresLicense } from '../../../license/require-license.decorator';
import { SsoProviderRoleImpactDto } from './dto/sso-provider-role-impact.dto';
import { SsoProviderAdministrationService } from './providers/provider-administration.service';

const ID_PARAM = { name: 'id', type: 'number', description: 'The ID of the SSO provider' };
const FORBIDDEN = `Forbidden - Insufficient permissions, or ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`;

/** Deleting an SSO provider, and what that does to the roles it gave. */
@ApiTags('Authentication')
@Controller('auth/sso')
@RequiresLicense(LicenseModuleType.SSO)
export class SsoProviderDeletionController {
  constructor(private readonly providers: SsoProviderAdministrationService) {}

  @Get('providers/:id/role-impact')
  @Auth('system.sso.manage')
  @ApiOperation({
    summary: 'Get how many users deleting an SSO provider affects',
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
    return this.providers.getRoleImpact(id, request.user as AuthenticatedUser);
  }

  @Delete('providers/:id')
  @Auth('system.sso.manage')
  @ApiOperation({ summary: 'Delete an SSO provider', operationId: 'deleteOneSSOProvider' })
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
      'and "convert" is fine.',
  })
  @ApiResponse({ status: 200, description: 'The SSO provider has been deleted' })
  @ApiResponse({ status: 400, description: 'Invalid roleHandling' })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - Insufficient permissions. The message `MISSING_ROLE_MANAGEMENT` or `ROLES_EXCEED_OWN_PERMISSIONS` ' +
      `says you may not delete the roles. ${LICENSE_REFUSAL_RESPONSE_DESCRIPTION}`,
  })
  @ApiResponse({ status: 404, description: 'Provider not found' })
  @ApiResponse({
    status: 409,
    description:
      'SSO_ROLE_HANDLING_REQUIRED: roles from the provider are still assigned (deleted accounts count too) and roleHandling is missing',
  })
  async deleteOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
    @Query('roleHandling', new ParseEnumPipe(SsoRoleHandling, { optional: true })) roleHandling?: SsoRoleHandling,
  ): Promise<void> {
    await this.providers.delete(id, request.user as AuthenticatedUser, roleHandling);
  }
}
