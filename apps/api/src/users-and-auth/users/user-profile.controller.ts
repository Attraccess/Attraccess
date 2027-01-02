import { resolveDateTimePreferences } from '@attraccess/shared';
import { Body, Controller, Get, HttpCode, Patch, Post, Req, UseInterceptors } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedRequest, AuthenticatedUser, SessionAuth } from '@attraccess/plugins-backend-sdk';
import { AuthRateLimitInterceptor } from '../rate-limiting/auth-rate-limit.interceptor';
import { LimitMailRequests } from '../rate-limiting/mail-request-limit.guard';
import { AuthRateLimit } from '../rate-limiting/rate-limit.decorator';
import { UsersService } from './users.service';
import { UserAdministrationService } from './user-administration.service';
import { auditOriginOf } from '../../audit/recorder/audit-event';
import { ChangeUsernameDto } from './dtos/changeUsername.dto';
import { ChangeNameDto } from './dtos/changeName.dto';
import { ChangeMyEmailDto } from './dtos/changeMyEmail.dto';
import { ChangeMyPasswordDto } from './dtos/changeMyPassword.dto';
import { OwnAccountService } from './own-account.service';
import { RetryAfterInterceptor } from '../rate-limiting/retry-after.interceptor';
import { identityCheckCallerOf } from '../auth/identity-check/identity-check-caller';
import type { SessionAuthenticatedRequest } from '../auth/session-request';
import { DeleteAccountConfirmDto } from './dtos/deleteAccountConfirm.dto';
import { DeleteAccountConfirmResultDto } from './dtos/deleteAccountConfirmResult.dto';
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
    private readonly ownAccount: OwnAccountService,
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
    status: 201,
    description: 'Account deleted, now or by an earlier confirmation with the same link.',
    type: DeleteAccountConfirmResultDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input data.',
  })
  async confirmDeleteAccount(@Body() body: DeleteAccountConfirmDto): Promise<DeleteAccountConfirmResultDto> {
    return this.administration.confirmSelfDeletion(body.email, body.token);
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

  @SessionAuth()
  @Post('me/password')
  @HttpCode(204)
  @UseInterceptors(RetryAfterInterceptor)
  @ApiOperation({
    summary: 'Change the password of the current user',
    description:
      'Needs the current password, and the authenticator code when two-factor authentication is enabled. Ends every ' +
      'other session of the user; this one, API tokens and connected AI apps keep working.',
    operationId: 'changeMyPassword',
  })
  @ApiResponse({ status: 204, description: 'Password changed.' })
  @ApiResponse({ status: 400, description: 'Invalid input data, or the new password breaks the password policy.' })
  @ApiResponse({
    status: 403,
    description: 'CurrentPasswordInvalid, TwoFactorRequired or TwoFactorInvalidCode, or an SSO user.',
  })
  @ApiResponse({ status: 409, description: 'NoLocalPassword: request a password reset by email instead.' })
  @ApiResponse({ status: 423, description: 'AccountLocked: too many failed attempts.' })
  async changeMyPassword(
    @Req() request: SessionAuthenticatedRequest,
    @Body() body: ChangeMyPasswordDto,
  ): Promise<void> {
    await this.ownAccount.changePassword(identityCheckCallerOf(request), body);
  }

  @LimitMailRequests('ownAccount')
  @SessionAuth()
  @Patch('me/email')
  @UseInterceptors(RetryAfterInterceptor)
  @ApiOperation({ summary: 'Change current user email address; needs an identity check', operationId: 'changeMyEmail' })
  @ApiResponse({ status: 200, description: 'Email changed.', type: UserDto })
  @ApiResponse({ status: 403, description: 'The identity check is missing or failed.' })
  @ApiResponse({
    status: 409,
    description: 'NoLocalPassword: the account has no sign-in method, set a password first.',
  })
  @ApiResponse({ status: 423, description: 'AccountLocked: too many failed identity checks.' })
  @ApiResponse({ status: 429, description: 'Too many requests, or too many verification emails to this address.' })
  async changeMyEmail(@Req() request: SessionAuthenticatedRequest, @Body() body: ChangeMyEmailDto): Promise<UserDto> {
    try {
      return toUserAccountDto(await this.ownAccount.changeEmail(identityCheckCallerOf(request), body, request.user));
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
