import { resolveDateTimePreferences } from '@attraccess/shared';
import { Body, Controller, Get, Patch, Post, Req, UseInterceptors } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedRequest, AuthenticatedUser, SessionAuth } from '@attraccess/plugins-backend-sdk';
import { AuthRateLimitInterceptor } from '../rate-limiting/auth-rate-limit.interceptor';
import { LimitMailRequests } from '../rate-limiting/mail-request-limit.guard';
import { AuthRateLimit } from '../rate-limiting/rate-limit.decorator';
import { RetryAfterInterceptor } from '../rate-limiting/retry-after.interceptor';
import { UsersService } from './users.service';
import { UserAdministrationService } from './user-administration.service';
import { auditOriginOf } from '../../audit/recorder/audit-event';
import { ChangeUsernameDto } from './dtos/changeUsername.dto';
import { ChangeNameDto } from './dtos/changeName.dto';
import { ChangeEmailDto } from './dtos/changeEmail.dto';
import { DeleteAccountConfirmDto } from './dtos/deleteAccountConfirm.dto';
import { UpdateLocaleDto } from './dtos/updateLocale.dto';
import { mapEmailSendError } from './email-send-error.util';
import { UpdateDateTimePreferencesDto } from './dtos/updateDateTimePreferences.dto';
import { CurrentUserDto } from './dtos/current-user.dto';
import { UserDto, toUserAccountDto } from './dtos/user.dto';

@ApiTags('Users')
@Controller('users')
@UseInterceptors(AuthRateLimitInterceptor)
export class UserProfileController {
  constructor(
    private readonly usersService: UsersService,
    private readonly administration: UserAdministrationService,
  ) {}

  @SessionAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get the current authenticated user', operationId: 'getCurrent' })
  @ApiResponse({
    status: 200,
    description: 'The current user.',
    type: CurrentUserDto,
  })
  @ApiResponse({
    status: 401,
    description: 'User is not authenticated.',
  })
  async getCurrent(@Req() request: AuthenticatedRequest): Promise<CurrentUserDto> {
    const user = request.user as AuthenticatedUser;
    return {
      id: user.id,
      username: user.username,
      firstName: user.firstName ?? null,
      lastName: user.lastName ?? null,
      email: user.email,
      locale: user.locale,
      ...resolveDateTimePreferences(user.dateTimeLocale),
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      deletedAt: user.deletedAt,
      externalIdentifier: user.externalIdentifier,
      creditBalance: user.creditBalance,
      billingFactor: user.billingFactor,
      effectivePermissions: user.effectivePermissions ? [...user.effectivePermissions] : [],
    };
  }

  @LimitMailRequests('ownAccount')
  @SessionAuth()
  @Post('me/delete-request')
  @ApiOperation({ summary: 'Request account deletion email', operationId: 'requestDeleteAccount' })
  @ApiResponse({
    status: 200,
    description: 'Delete account confirmation email sent.',
  })
  @ApiResponse({ status: 429, description: 'Too many requests.' })
  async requestDeleteAccount(@Req() request: AuthenticatedRequest): Promise<void> {
    try {
      await this.usersService.requestSelfDeletion(request.user.id);
    } catch (error) {
      throw mapEmailSendError(error);
    }
  }

  @Post('me/delete-confirm')
  @AuthRateLimit('delete_account_confirm', { clearFailuresOnSuccess: false })
  @ApiOperation({ summary: 'Confirm account deletion via email token', operationId: 'confirmDeleteAccount' })
  @ApiResponse({
    status: 200,
    description: 'Account deleted.',
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data.',
  })
  async confirmDeleteAccount(@Body() body: DeleteAccountConfirmDto): Promise<void> {
    await this.usersService.confirmSelfDeletion(body.email, body.token);
  }

  @SessionAuth()
  @Patch('me/username')
  @ApiOperation({ summary: 'Change current user username (limit once per day)', operationId: 'changeMyUsername' })
  @ApiResponse({ status: 200, description: 'Username changed.', type: UserDto })
  async changeMyUsername(@Req() request: AuthenticatedRequest, @Body() body: ChangeUsernameDto): Promise<UserDto> {
    return toUserAccountDto(await this.usersService.changeUsername(request.user.id, body.username, request.user));
  }

  @SessionAuth()
  @Patch('me/name')
  @ApiOperation({ summary: 'Change current user first and last name', operationId: 'changeMyName' })
  @ApiResponse({ status: 200, description: 'Name changed.', type: UserDto })
  @ApiResponse({ status: 403, description: 'The identity provider manages the name of SSO users.' })
  async changeMyName(@Req() request: AuthenticatedRequest, @Body() body: ChangeNameDto): Promise<UserDto> {
    return toUserAccountDto(await this.administration.changeName(request.user.id, body, auditOriginOf(request)));
  }

  @LimitMailRequests('ownAccount')
  @SessionAuth()
  @UseInterceptors(RetryAfterInterceptor)
  @Patch('me/email')
  @ApiOperation({ summary: 'Change current user email address', operationId: 'changeMyEmail' })
  @ApiResponse({ status: 200, description: 'Email changed.', type: UserDto })
  @ApiResponse({ status: 429, description: 'Too many requests, or too many verification emails to this address.' })
  async changeMyEmail(@Req() request: AuthenticatedRequest, @Body() body: ChangeEmailDto): Promise<UserDto> {
    try {
      return toUserAccountDto(await this.usersService.changeEmail(request.user.id, body.email, request.user));
    } catch (error) {
      throw mapEmailSendError(error);
    }
  }

  @SessionAuth()
  @Patch('me/date-time-preferences')
  @ApiOperation({ summary: 'Update date and time display preferences', operationId: 'updateMyDateTimePreferences' })
  @ApiResponse({ status: 200, description: 'Preferences updated.', type: CurrentUserDto })
  async updateMyDateTimePreferences(
    @Req() request: AuthenticatedRequest,
    @Body() body: UpdateDateTimePreferencesDto,
  ): Promise<CurrentUserDto> {
    const updated = await this.usersService.updateDateTimePreferences(request.user.id, body);
    return {
      ...(await this.getCurrent(request)),
      dateTimeLocale: updated.dateTimeLocale,
    };
  }

  @SessionAuth()
  @Patch('me/locale')
  @ApiOperation({
    summary: 'Update preferred locale',
    operationId: 'updateMyLocale',
  })
  @ApiResponse({ status: 200, description: 'Locale updated.', type: UserDto })
  async updateMyLocale(@Req() request: AuthenticatedRequest, @Body() body: UpdateLocaleDto): Promise<UserDto> {
    return toUserAccountDto(await this.usersService.updateLocale(request.user.id, body.locale));
  }
}
