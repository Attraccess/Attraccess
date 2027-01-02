import { SsoRoleHandling } from '@attraccess/application-models';
import { Auth, AuthenticatedUser, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';
import { Controller, Delete, Get, Param, ParseEnumPipe, ParseIntPipe, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditOriginOf } from '../../audit/recorder/audit-event';
import type { SessionAuthenticatedRequest } from '../auth/session-request';
import { SsoDisconnectResultDto, UserSsoLinkDto } from './dtos/userSsoLink.dto';
import { SsoDisconnectService } from './sso-disconnect.service';

/**
 * One user's link to an SSO provider. Without a license requirement: disconnecting is how accounts get back in when
 * single sign-on stops working for them.
 */
@ApiTags('Users')
@Controller('users')
export class UserSsoLinkController {
  constructor(private readonly ssoLinks: SsoDisconnectService) {}

  @Get(':id/sso-link')
  @Auth('users.read')
  @ApiOperation({ summary: "Get a user's SSO link and what disconnecting it affects", operationId: 'getUserSsoLink' })
  @ApiResponse({ status: 200, type: UserSsoLinkDto })
  @ApiResponse({ status: 403, description: 'Missing users.read.' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  async getUserSsoLink(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: SessionAuthenticatedRequest,
  ): Promise<UserSsoLinkDto> {
    return this.ssoLinks.describe(id, request.user as AuthenticatedUser);
  }

  @Delete(':id/sso-link')
  @Auth('users.update')
  @ApiOperation({
    summary: 'Disconnect a user from single sign-on',
    description:
      'The user then signs in with a password and gets an email with a link to set one. While the provider exists, ' +
      "the user's sessions end, except your own current one.",
    operationId: 'disconnectUserSso',
  })
  @ApiQuery({
    name: 'roleHandling',
    required: false,
    enum: SsoRoleHandling,
    description:
      'What happens to the roles the user got from the provider. "convert": they stay as manually assigned roles. ' +
      '"delete": they are removed (needs users.roles.manage and every permission of those roles; the last ' +
      'administrator keeps the role). Required when getUserSsoLink lists roles.',
  })
  @ApiResponse({ status: 200, type: SsoDisconnectResultDto })
  @ApiResponse({
    status: 403,
    description:
      'Missing users.update, UserPermissionsExceedYourOwn, MISSING_ROLE_MANAGEMENT or ROLES_EXCEED_OWN_PERMISSIONS.',
  })
  @ApiResponse({ status: 404, description: 'User not found.' })
  @ApiResponse({
    status: 409,
    description:
      'SSO_NOT_LINKED, SSO_ROLE_HANDLING_REQUIRED (the user has roles from the provider and roleHandling is ' +
      'missing), or SSO_SELF_LOCKOUT (your own account while email is not set up).',
  })
  @NotAnMcpTool('Credential flow: changes how another user signs in')
  async disconnectUserSso(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: SessionAuthenticatedRequest,
    @Query('roleHandling', new ParseEnumPipe(SsoRoleHandling, { optional: true })) roleHandling?: SsoRoleHandling,
  ): Promise<SsoDisconnectResultDto> {
    return this.ssoLinks.disconnect(
      id,
      roleHandling,
      request.user as AuthenticatedUser,
      request.authSession?.id,
      auditOriginOf(request),
    );
  }
}
