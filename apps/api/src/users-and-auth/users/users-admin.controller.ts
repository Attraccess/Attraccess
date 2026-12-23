import { toUserSummary, type UserSortField } from '@attraccess/application-models';
import { Auth, AuthenticatedRequest, NotAnMcpTool } from '@attraccess/plugins-backend-sdk';

import {
  BadRequestException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Logger,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseInterceptors,
  Body,
  Patch,
  Post,
} from '@nestjs/common';

import { ApiExtraModels, ApiOperation, ApiResponse, ApiTags, getSchemaPath } from '@nestjs/swagger';

import { auditOriginOf } from '../../audit/recorder/audit-event';

import { UserNotFoundException } from '../../exceptions/user.notFound.exception';

import { computeNextPage } from '../../types/response';

import { AuthRateLimitInterceptor } from '../rate-limiting/auth-rate-limit.interceptor';

import { FindManyUsersQueryDto } from './dtos/findManyUsersQuery.dto';

import { PaginatedUserSummariesResponseDto, PaginatedUsersResponseDto } from './dtos/paginatedUsersResponse.dto';

import { UsersService } from './users.service';
import { UserAdministrationService } from './user-administration.service';
import { UserDto, toUserAccountDto } from './dtos/user.dto';

import { ChangeBillingFactorDto } from './dtos/changeBillingFactor.dto';

import { ChangeEmailDto } from './dtos/changeEmail.dto';

import { ChangeUsernameDto } from './dtos/changeUsername.dto';

import { ChangeNameDto } from './dtos/changeName.dto';

import { SetUserPasswordDto } from './dtos/setUserPassword.dto';

import { SetUserDisabledDto } from './dtos/setUserDisabled.dto';

import { UserLockoutDto } from './dtos/userLockout.dto';

import { mapEmailSendError } from './email-send-error.util';

/**
 * The sort fields anyone may use. The others order users by hidden data (email, external id, verification status),
 * so comparing neighbouring rows would leak it; they need users.read like the matching filters.
 */
const PUBLIC_USER_SORT_FIELDS: ReadonlySet<UserSortField> = new Set<UserSortField>(['id', 'name']);

const PERMISSIONS_EXCEED =
  'Missing users.update, or UserPermissionsExceedYourOwn: the user has permissions you do not have.';

@ApiTags('Users')
@Controller('users')
@UseInterceptors(AuthRateLimitInterceptor)
export class UsersAdminController {
  constructor(
    protected readonly usersService: UsersService,
    protected readonly administration: UserAdministrationService,
  ) {}

  protected readonly logger = new Logger(UsersAdminController.name);

  @Auth()
  @Get(':id')
  @ApiOperation({ summary: 'Get a user by ID', operationId: 'getOneUserById' })
  @ApiResponse({
    status: 200,
    description: 'The user with the specified ID.',
    type: UserDto,
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - User does not have permission to access this resource.',
  })
  @ApiResponse({
    status: 404,
    description: 'User not found.',
    type: UserNotFoundException,
  })
  async getOneById(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest): Promise<UserDto> {
    const authenticatedUser = request.user;

    // Allow access if the user is requesting their own data or has users.read permission
    if (authenticatedUser?.id !== id && !authenticatedUser.effectivePermissions?.has('users.read')) {
      this.logger.debug(
        `Access denied - User ID ${authenticatedUser.id} attempting to access user ID ${id} without required permissions`,
      );
      throw new ForbiddenException();
    }

    const user = await this.usersService.findOne({ id }, ['authenticationDetails']);
    if (!user) {
      this.logger.debug(`User not found with ID: ${id}`);
      throw new UserNotFoundException(id);
    }

    return toUserAccountDto(user);
  }

  @Delete(':id')
  @Auth('users.delete')
  @ApiOperation({ summary: 'Delete a user', operationId: 'deleteUser' })
  @ApiResponse({
    status: 200,
    description: 'User deleted.',
  })
  @ApiResponse({
    status: 403,
    description: 'Missing users.delete, or UserPermissionsExceedYourOwn: the user has permissions you do not have.',
  })
  async deleteOne(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest): Promise<void> {
    if (request.user.id === id) {
      throw new BadRequestException('DeleteAccountUseSelfEndpoint');
    }

    await this.administration.deleteUser(id, request.user, auditOriginOf(request));
  }

  @Get()
  @Auth()
  @ApiExtraModels(PaginatedUserSummariesResponseDto, PaginatedUsersResponseDto)
  @ApiOperation({ summary: 'Get a paginated list of users', operationId: 'findMany' })
  @ApiResponse({
    status: 200,
    description: 'List of users.',
    schema: {
      oneOf: [
        { $ref: getSchemaPath(PaginatedUserSummariesResponseDto) },
        { $ref: getSchemaPath(PaginatedUsersResponseDto) },
      ],
    },
  })
  @ApiResponse({
    status: 403,
    description:
      'Forbidden - user filters, sorting by fields other than id and name, and role data require users.read permission.',
  })
  async findMany(
    @Query() query: FindManyUsersQueryDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<PaginatedUserSummariesResponseDto | PaginatedUsersResponseDto> {
    const canReadUsers = request.user.effectivePermissions?.has('users.read') ?? false;

    // User filter criteria, sorting by hidden fields and role data are sensitive; only expose them to users.read holders.
    if (
      (query.includeRoles ||
        query.roleId !== undefined ||
        query.roleIds !== undefined ||
        query.excludeRoleIds !== undefined ||
        query.emailVerified !== undefined ||
        query.ssoProviderIds !== undefined ||
        query.excludeSsoProviderIds !== undefined ||
        query.ssoProviderNone !== undefined ||
        query.hasSsoProvider !== undefined ||
        (query.sortBy !== undefined && !PUBLIC_USER_SORT_FIELDS.has(query.sortBy))) &&
      !canReadUsers
    ) {
      throw new ForbiddenException();
    }
    const result = await this.usersService.findMany({
      page: query.page,
      limit: query.limit,
      search: query.search,
      searchEmail: canReadUsers,
      ids: query.ids,
      roleId: query.roleId,
      roleIds: query.roleIds,
      excludeRoleIds: query.excludeRoleIds,
      roleMatch: query.roleMatch,
      emailVerified: query.emailVerified,
      ssoProviderIds: query.ssoProviderIds,
      excludeSsoProviderIds: query.excludeSsoProviderIds,
      ssoProviderNone: query.ssoProviderNone,
      hasSsoProvider: query.hasSsoProvider,
      ssoProviderMatch: query.ssoProviderMatch,
      includeRoles: query.includeRoles,
      sortBy: query.sortBy,
      sortDirection: query.sortDirection,
    });
    this.logger.debug(`Found ${result.total} users total, returning ${result.data.length} users`);
    return {
      ...result,
      data: canReadUsers ? result.data.map(toUserAccountDto) : result.data.map((user) => toUserSummary(user)),
      nextPage: computeNextPage(result.page, result.limit, result.total),
    };
  }

  @Post(':id/password')
  @Auth('users.update')
  @ApiOperation({
    summary: "Set another user's password directly",
    description: 'Ends all sessions of the user. Their API tokens and connected AI apps keep working.',
    operationId: 'setUserPassword',
  })
  @ApiResponse({
    status: 200,
    description: 'The password has been successfully updated.',
    schema: {
      type: 'object',
      properties: {
        message: { type: 'string', example: 'Password updated successfully' },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data, or ChangeOwnPasswordUseSelfEndpoint: use POST /users/me/password for yourself.',
  })
  @ApiResponse({ status: 403, description: PERMISSIONS_EXCEED })
  @ApiResponse({
    status: 404,
    description: 'User not found.',
  })
  @NotAnMcpTool('Credential flow: sets the password of another user')
  async setUserPassword(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetUserPasswordDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ message: string }> {
    if (request.user.id === id) {
      throw new BadRequestException('ChangeOwnPasswordUseSelfEndpoint');
    }
    await this.administration.setPassword(id, body, request.user, auditOriginOf(request));
    return { message: 'Password updated successfully' };
  }

  @Patch(':id/username')
  @Auth('users.update')
  @ApiOperation({ summary: "Admin: Change a user's username (no limit)", operationId: 'changeUserUsername' })
  @ApiResponse({ status: 200, description: 'Username changed.', type: UserDto })
  async changeUserUsername(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeUsernameDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserDto> {
    return toUserAccountDto(
      await this.administration.changeUsername(id, body.username, request.user, auditOriginOf(request)),
    );
  }

  @Patch(':id/name')
  @Auth('users.update')
  @ApiOperation({ summary: "Admin: Change a user's first and last name", operationId: 'changeUserName' })
  @ApiResponse({ status: 200, description: 'Name changed.', type: UserDto })
  @ApiResponse({ status: 403, description: 'The identity provider manages the name of SSO users.' })
  async changeUserName(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeNameDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserDto> {
    return toUserAccountDto(await this.administration.changeName(id, body, auditOriginOf(request)));
  }

  @Patch(':id/email')
  @Auth('users.update')
  @ApiOperation({ summary: "Admin: Change a user's email address", operationId: 'changeUserEmail' })
  @ApiResponse({ status: 200, description: 'Email changed.', type: UserDto })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data, or ChangeOwnEmailUseSelfEndpoint: use PATCH /users/me/email for yourself.',
  })
  @ApiResponse({ status: 403, description: PERMISSIONS_EXCEED })
  @NotAnMcpTool('Credential flow: moves the address that resets the password of another user')
  async changeUserEmail(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeEmailDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserDto> {
    if (request.user.id === id) {
      throw new BadRequestException('ChangeOwnEmailUseSelfEndpoint');
    }
    try {
      return toUserAccountDto(
        await this.administration.changeEmail(id, body.email, request.user, auditOriginOf(request)),
      );
    } catch (error) {
      throw mapEmailSendError(error);
    }
  }

  @Patch(':id/disabled')
  @Auth('users.update')
  @ApiOperation({
    summary: 'Disable or enable a user',
    description:
      'A disabled user cannot sign in by any method, their sessions end, and their API tokens, MCP access tokens ' +
      'and NFC cards are refused until they are enabled again. An MCP client that refreshes meanwhile must reconnect.',
    operationId: 'setUserDisabled',
  })
  @ApiResponse({ status: 200, description: 'The user with the new state.', type: UserDto })
  @ApiResponse({ status: 400, description: 'CannotDisableOwnAccount: you cannot disable your own account.' })
  @ApiResponse({ status: 403, description: 'Missing users.update, or the user is the last enabled administrator.' })
  @ApiResponse({ status: 404, description: 'User not found.', type: UserNotFoundException })
  async setUserDisabled(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetUserDisabledDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserDto> {
    return toUserAccountDto(
      await this.administration.setDisabled(id, body.isDisabled, request.user, auditOriginOf(request)),
    );
  }

  @Get(':id/lockout')
  @Auth('users.update')
  @ApiOperation({
    summary: 'Whether a user is locked out after too many wrong passwords',
    operationId: 'getUserLockout',
  })
  @ApiResponse({ status: 200, description: 'The lock of the account.', type: UserLockoutDto })
  @ApiResponse({ status: 403, description: 'Missing users.update.' })
  @ApiResponse({ status: 404, description: 'User not found.', type: UserNotFoundException })
  async getUserLockout(@Param('id', ParseIntPipe) id: number): Promise<UserLockoutDto> {
    return { lockedUntil: await this.administration.getLockedUntil(id) };
  }

  @Post(':id/unlock')
  @HttpCode(204)
  @Auth('users.update')
  @ApiOperation({
    summary: 'Unlock a user who is locked out after too many wrong passwords',
    description:
      'Lifts the lock of the account and the block of its username and email address at the addresses the wrong ' +
      'passwords came from. The limit of failed attempts per address, over all accounts, stays.',
    operationId: 'unlockUser',
  })
  @ApiResponse({ status: 204, description: 'The user can sign in again.' })
  @ApiResponse({ status: 400, description: 'CannotUnlockOwnAccount: another administrator has to unlock you.' })
  @ApiResponse({ status: 403, description: PERMISSIONS_EXCEED })
  @ApiResponse({ status: 404, description: 'User not found.', type: UserNotFoundException })
  @NotAnMcpTool('Credential flow: lifts the protection against guessing the password of another user')
  async unlockUser(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest): Promise<void> {
    await this.administration.unlock(id, request.user, auditOriginOf(request));
  }

  @Patch(':id/billing-factor')
  @Auth('billing.manage')
  @ApiOperation({ summary: "Change a user's billing factor", operationId: 'changeUserBillingFactor' })
  @ApiResponse({ status: 200, description: 'Billing factor changed.', type: UserDto })
  async changeUserBillingFactor(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeBillingFactorDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<UserDto> {
    return toUserAccountDto(
      await this.administration.changeBillingFactor(id, body.billingFactor, auditOriginOf(request)),
    );
  }
}
